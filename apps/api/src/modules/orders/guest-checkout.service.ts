import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, OnModuleInit,
  ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Connection } from 'mongoose';
import { z } from 'zod';
import { loadEnvironment } from '../../config/environment.js';
import { RedisKeyValueService } from '../../database/redis/redis-kv.service.js';
import { ProviderEmailTransport } from '../notifications/email.service.js';

const ContactSchema = z.object({ email: z.string().email(), guestSessionId: z.string().regex(/^[a-f0-9]{64}$/) });
const VerifySchema = ContactSchema.extend({ challengeId: z.string().uuid(), otp: z.string().regex(/^\d{6}$/) });
const CHALLENGE_MINUTES = 10;

@Injectable()
export class GuestCheckoutService implements OnModuleInit {
  constructor(
    @InjectConnection() private readonly mongo: Connection,
    @Inject(RedisKeyValueService) private readonly rateLimiter: RedisKeyValueService,
    @Inject(ProviderEmailTransport) private readonly email: ProviderEmailTransport,
  ) {}

  async onModuleInit() {
    await Promise.all([
      this.mongo.collection('guest_checkout_challenges').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.mongo.collection('guest_checkout_sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.mongo.collection('guest_checkout_sessions').createIndex({ tokenHash: 1 }, { unique: true }),
    ]);
  }

  private hash(value: string) {
    return createHash('sha256').update(value).digest('hex');
  }

  private otpHash(challengeId: string, email: string, otp: string) {
    return this.hash(`${challengeId}\0${email}\0${otp}\0${loadEnvironment().jwtSecret}`);
  }

  private async limit(key: string, max: number) {
    const { count, retryAfter } = await this.rateLimiter.incrementWindow(`guest-checkout:${this.hash(key)}`, 15 * 60);
    if (count > max) throw new HttpException('Vui lòng thử lại sau', HttpStatus.TOO_MANY_REQUESTS,
      { cause: { retryAfter } });
  }

  async requestContact(raw: unknown, ip: string) {
    const parsed = ContactSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Email hoặc phiên giỏ không hợp lệ');
    const email = parsed.data.email.trim().toLowerCase();
    const guestSessionId = parsed.data.guestSessionId;
    await this.limit(`request-ip:${ip}`, 20);
    await this.limit(`request-contact:${ip}:${email}:${guestSessionId}`, 3);
    const config = loadEnvironment();
    if (process.env.NODE_ENV === 'production' && config.emailProvider === 'console') {
      throw new ServiceUnavailableException('Xác thực email chưa được cấu hình');
    }
    const challengeId = randomUUID();
    const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.mongo.collection('guest_checkout_challenges').insertOne({
      _id: challengeId as never, guestSessionId, email,
      otpHash: this.otpHash(challengeId, email, otp), attempts: 0,
      expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000),
    });
    try {
      await this.email.send({ to: email, subject: 'Mã xác thực đặt hàng · Mây & Len',
        text: `Mã xác thực đặt hàng của bạn: ${otp}. Mã có hiệu lực ${CHALLENGE_MINUTES} phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`,
        html: `<p>Mã xác thực đặt hàng: <strong>${otp}</strong>.</p><p>Mã có hiệu lực ${CHALLENGE_MINUTES} phút.</p>`,
      });
    } catch {
      await this.mongo.collection('guest_checkout_challenges').deleteOne({ _id: challengeId as never });
      throw new ServiceUnavailableException('Chưa gửi được email xác thực');
    }
    return { challengeId, expiresInSeconds: CHALLENGE_MINUTES * 60 };
  }

  async verifyContact(raw: unknown, ip: string) {
    const parsed = VerifySchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Mã xác thực không hợp lệ');
    const { challengeId, guestSessionId, otp } = parsed.data;
    const email = parsed.data.email.trim().toLowerCase();
    await this.limit(`verify-ip:${ip}`, 30);
    const challenge = await this.mongo.collection('guest_checkout_challenges').findOneAndUpdate({
      _id: challengeId as never, guestSessionId, email, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 },
    }, { $inc: { attempts: 1 } }, { returnDocument: 'before' });
    const expected = Buffer.from(this.otpHash(challengeId, email, otp), 'hex');
    const actual = Buffer.from(String(challenge?.['otpHash'] ?? ''), 'hex');
    if (!challenge || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException('Mã xác thực không hợp lệ hoặc đã hết hạn');
    }
    const consumed = await this.mongo.collection('guest_checkout_challenges').findOneAndDelete({
      _id: challengeId as never, guestSessionId, email, otpHash: challenge['otpHash'],
    });
    if (!consumed) throw new UnauthorizedException('Mã xác thực đã được sử dụng');
    const token = randomBytes(32).toString('base64url');
    await this.mongo.collection('guest_checkout_sessions').insertOne({
      tokenHash: this.hash(token), guestSessionId, email, expiresAt: new Date(Date.now() + 30 * 60_000),
    });
    return { token, email, expiresInSeconds: 30 * 60 };
  }

  async verifiedEmail(token: string | undefined, guestSessionId: string): Promise<string> {
    if (!token || token.length > 256) throw new UnauthorizedException('Cần xác thực email trước khi đặt hàng');
    const session = await this.mongo.collection('guest_checkout_sessions').findOne({
      tokenHash: this.hash(token), guestSessionId, expiresAt: { $gt: new Date() },
    });
    if (!session || typeof session['email'] !== 'string') throw new UnauthorizedException('Phiên xác thực email đã hết hạn');
    return session['email'];
  }
}
