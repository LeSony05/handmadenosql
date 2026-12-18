import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, OnModuleInit,
  ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Connection } from 'mongoose';
import { z } from 'zod';
import { loadEnvironment } from '../../config/environment.js';
import { RedisKeyValueService } from '../../database/redis/redis-kv.service.js';
import { ProviderEmailTransport } from '../notifications/email.service.js';
import { AuthService } from './auth.service.js';
import { USERS_REPOSITORY, type UsersRepositoryPort } from './users.repository.js';

const RequestSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });
const VerifySchema = RequestSchema.extend({ challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/) });
const CODE_TTL_SECONDS = 10 * 60;

@Injectable()
export class EmailLoginService implements OnModuleInit {
  constructor(
    @InjectConnection() private readonly mongo: Connection,
    @Inject(RedisKeyValueService) private readonly rateLimiter: RedisKeyValueService,
    @Inject(ProviderEmailTransport) private readonly emailTransport: ProviderEmailTransport,
    @Inject(USERS_REPOSITORY) private readonly users: UsersRepositoryPort,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async onModuleInit() {
    await this.mongo.collection('email_login_challenges').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }

  private hashCode(challengeId: string, email: string, code: string) {
    return createHash('sha256').update(`${challengeId}\0${email}\0${code}\0${loadEnvironment().jwtSecret ?? ''}`).digest('hex');
  }

  private async limit(key: string, max: number) {
    const digest = createHash('sha256').update(key).digest('hex');
    const { count, retryAfter } = await this.rateLimiter.incrementWindow(`email-login:${digest}`, 15 * 60);
    if (count > max) throw new HttpException(`Thử lại sau ${retryAfter} giây`, HttpStatus.TOO_MANY_REQUESTS);
  }

  async requestCode(raw: unknown, ip: string) {
    const parsed = RequestSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Nhập địa chỉ email hợp lệ');
    const { email } = parsed.data;
    await this.limit(`request-ip:${ip}`, 20);
    await this.limit(`request-email:${ip}:${email}`, 3);
    if (loadEnvironment().emailProvider === 'console' && process.env.NODE_ENV !== 'test') {
      throw new ServiceUnavailableException('Gửi mã email chưa được cấu hình. Hãy đăng nhập bằng mật khẩu.');
    }

    const user = await this.users.findByEmail(email);
    if (!user || user.status !== 'active' || user.role !== 'customer') {
      return { sent: true, challengeId: randomUUID(), expiresInSeconds: CODE_TTL_SECONDS };
    }
    const challengeId = randomUUID();
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.mongo.collection('email_login_challenges').insertOne({
      _id: challengeId as never, userId: user.id, email,
      codeHash: this.hashCode(challengeId, email, code), attempts: 0,
      expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000),
    });
    try {
      await this.emailTransport.send({
        to: email, subject: 'Mã đăng nhập Mây & Len',
        text: `Mã đăng nhập của bạn: ${code}. Mã có hiệu lực 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`,
        html: `<p>Mã đăng nhập: <strong>${code}</strong>.</p><p>Mã có hiệu lực 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>`,
      });
    } catch {
      await this.mongo.collection('email_login_challenges').deleteOne({ _id: challengeId as never });
      throw new ServiceUnavailableException('Chưa gửi được mã đăng nhập. Vui lòng thử lại sau.');
    }
    return { sent: true, challengeId, expiresInSeconds: CODE_TTL_SECONDS };
  }

  async verifyCode(raw: unknown, ip: string) {
    const parsed = VerifySchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Mã đăng nhập không hợp lệ');
    const { email, challengeId, code } = parsed.data;
    await this.limit(`verify-ip:${ip}`, 30);
    const challenge = await this.mongo.collection('email_login_challenges').findOneAndUpdate({
      _id: challengeId as never, email, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 },
    }, { $inc: { attempts: 1 } }, { returnDocument: 'before' });
    const expected = Buffer.from(this.hashCode(challengeId, email, code), 'hex');
    const actual = Buffer.from(String(challenge?.['codeHash'] ?? ''), 'hex');
    if (!challenge || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException('Mã đăng nhập không đúng hoặc đã hết hạn');
    }
    const consumed = await this.mongo.collection('email_login_challenges').findOneAndDelete({
      _id: challengeId as never, email, codeHash: challenge['codeHash'],
    });
    if (!consumed) throw new UnauthorizedException('Mã đăng nhập đã được sử dụng');
    return this.auth.loginWithVerifiedEmail(String(challenge['userId']), email);
  }
}
