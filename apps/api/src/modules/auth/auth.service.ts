import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  ChangePasswordInputSchema,
  ForgotPasswordInputSchema,
  LoginInputSchema,
  RefreshTokenInputSchema,
  RegisterInputSchema,
  ResendVerificationInputSchema,
  ResetPasswordInputSchema,
  SavedAddressInputSchema,
  VerifyEmailInputSchema,
  VerifyStaffMfaInputSchema,
  type AuthSession,
  type UserProfile,
  type UserRole,
} from '@handmade/shared-types';
import { USERS_REPOSITORY, type StoredUserRecord, type UsersRepositoryPort } from './users.repository.js';
import { AuthMailService } from './auth-mail.service.js';
import { loadEnvironment } from '../../config/environment.js';
import { REDIS_KV_STORE, type RedisKeyValueStorePort } from '../../database/redis/redis-kv.service.js';
import { loginRateKey } from './rate-limit-key.js';
import { setRequestUser } from '../../common/logging/request-context.js';
import { ProviderEmailTransport } from '../notifications/email.service.js';

export interface JwtClaims {
  sub: string;
  email: string;
  role: UserRole;
  type: 'access' | 'refresh';
  jti: string;
  ver: number;
  exp: number;
}

const ACCESS_TTL_SECONDS = 3600;
const REFRESH_TTL_SECONDS = 7 * 24 * 3600;
const DEV_JWT_SECRET = randomBytes(48).toString('hex');

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function publicUser(user: StoredUserRecord): UserProfile {
  return {
    id: user.id, fullName: user.fullName, email: user.email, phone: user.phone,
    role: user.role, status: user.status, emailVerified: user.emailVerified ?? false,
    createdAt: user.createdAt,
  };
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const storedKey = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedKey.length) return false;
  return timingSafeEqual(derived, storedKey);
}

@Injectable()
export class AuthService {
  private readonly secret: string;

  constructor(
    @Inject(USERS_REPOSITORY)
    private readonly usersRepository: UsersRepositoryPort,
    @Inject(AuthMailService)
    private readonly mail: AuthMailService,
    @Optional() @Inject(REDIS_KV_STORE)
    private readonly rateLimiter?: RedisKeyValueStorePort,
    @Optional() @Inject(ProviderEmailTransport)
    private readonly mfaEmail?: ProviderEmailTransport,
  ) {
    const configuredSecret = loadEnvironment().jwtSecret;
    if (process.env.NODE_ENV === 'production' && (configuredSecret?.length ?? 0) < 32) {
      throw new Error('Production requires JWT_SECRET with at least 32 characters');
    }
    this.secret = configuredSecret || DEV_JWT_SECRET;
  }

  private signJwt(claims: Omit<JwtClaims, 'exp'>, ttlSeconds: number): string {
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        ...claims,
        exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      }),
    );
    const signature = createHmac('sha256', this.secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    return `${header}.${payload}.${signature}`;
  }

  private verifyJwt(token: string, expectedType: JwtClaims['type']): JwtClaims {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('Token không hợp lệ');
    }
    const [header, payload, signature] = parts as [string, string, string];
    const expectedSig = createHmac('sha256', this.secret)
      .update(`${header}.${payload}`)
      .digest('base64url');

    const received = Buffer.from(signature);
    const expected = Buffer.from(expectedSig);
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      throw new UnauthorizedException('Chữ ký token không hợp lệ');
    }
    let decoded: JwtClaims;
    try {
      const decodedHeader = JSON.parse(base64UrlDecode(header)) as { alg?: string };
      decoded = JSON.parse(base64UrlDecode(payload)) as JwtClaims;
      if (decodedHeader.alg !== 'HS256') throw new Error('alg');
    } catch {
      throw new UnauthorizedException('Token không hợp lệ');
    }
    if (decoded.type !== expectedType || typeof decoded.sub !== 'string' || typeof decoded.jti !== 'string' || !Number.isInteger(decoded.ver)) {
      throw new UnauthorizedException('Loại token không hợp lệ');
    }
    if (!Number.isFinite(decoded.exp) || decoded.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Token đã hết hạn');
    }
    return decoded;
  }

  async verifyAccessToken(token: string): Promise<JwtClaims> {
    const claims = this.verifyJwt(token, 'access');
    const user = await this.usersRepository.findById(claims.sub);
    if (!user || user.status !== 'active' || user.tokenVersion !== claims.ver || user.role !== claims.role) {
      throw new UnauthorizedException('Phiên đăng nhập đã bị thu hồi');
    }
    const session = await this.usersRepository.findRefreshSession(claims.jti);
    if (!session || session.userId !== user.id || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hiệu lực');
    }
    return claims;
  }

  async authenticate(authorization: string | undefined, ...roles: UserRole[]): Promise<JwtClaims> {
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException('Thiếu access token');
    const claims = await this.verifyAccessToken(authorization.slice(7).trim());
    setRequestUser(claims.sub);
    if (roles.length && !roles.includes(claims.role) && !(claims.role === 'owner' && roles.includes('admin'))) {
      throw new ForbiddenException('Không đủ quyền truy cập');
    }
    return claims;
  }

  private async buildSession(user: StoredUserRecord): Promise<AuthSession> {
    const jti = randomUUID();
    const issuedAt = Date.now();
    const claims = { sub: user.id, email: user.email, role: user.role, ver: user.tokenVersion };
    const accessToken = this.signJwt(
      { ...claims, jti, type: 'access' },
      ACCESS_TTL_SECONDS,
    );
    const refreshToken = this.signJwt(
      { ...claims, jti, type: 'refresh' },
      REFRESH_TTL_SECONDS,
    );
    await this.usersRepository.createRefreshSession({ jti, userId: user.id, tokenHash: tokenHash(refreshToken), expiresAt: new Date(issuedAt + REFRESH_TTL_SECONDS * 1000) });
    return {
      accessToken,
      refreshToken,
      expiresInSeconds: ACCESS_TTL_SECONDS,
      user: publicUser(user),
    };
  }

  async register(rawInput: unknown, role: UserRole = 'customer'): Promise<AuthSession> {
    const parsed = RegisterInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Thông tin đăng ký không hợp lệ',
        issues: parsed.error.issues,
      });
    }

    const created = await this.usersRepository.create({
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      passwordHash: hashPassword(parsed.data.password),
      phone: parsed.data.phone,
      role,
    });

    if (role === 'customer') await this.sendVerification(created);
    return this.buildSession(created);
  }

  async login(rawInput: unknown, ip = 'unknown'): Promise<AuthSession | { mfaRequired: true; challengeId: string }> {
    const parsed = LoginInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Thông tin đăng nhập không hợp lệ',
      });
    }

    const found = await this.usersRepository.findByEmail(parsed.data.email);
    if (!found || found.status !== 'active' ||
      !verifyPassword(parsed.data.password, found.passwordHash)) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }

    await this.rateLimiter?.del(loginRateKey(ip, parsed.data.email));
    if (['admin', 'owner'].includes(found.role) && (process.env.NODE_ENV === 'production' || process.env.REQUIRE_STAFF_MFA === 'true')) {
      if (!this.usersRepository.createMfaChallenge || !this.mfaEmail ||
        (process.env.NODE_ENV === 'production' && loadEnvironment().emailProvider === 'console')) {
        throw new ServiceUnavailableException('Xác thực hai bước quản trị chưa được cấu hình');
      }
      const challengeId = randomUUID();
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const codeHash = createHash('sha256').update(`${challengeId}:${code}:${this.secret}`).digest('hex');
      await this.usersRepository.createMfaChallenge({ challengeId, userId: found.id, codeHash,
        expiresAt: new Date(Date.now() + 5 * 60_000) });
      await this.mfaEmail.send({ to: found.email, subject: 'Mã đăng nhập quản trị Mây & Len',
        text: `Mã xác thực đăng nhập: ${code}. Mã có hiệu lực 5 phút. Nếu bạn không đăng nhập, hãy bỏ qua email này.`,
        html: `<p>Mã xác thực đăng nhập: <strong>${code}</strong>.</p><p>Mã có hiệu lực 5 phút.</p>` });
      return { mfaRequired: true, challengeId };
    }
    return this.buildSession(found);
  }

  async loginWithVerifiedEmail(userId: string, email: string): Promise<AuthSession> {
    const user = await this.usersRepository.findById(userId);
    if (!user || user.status !== 'active' || user.role !== 'customer' || user.email !== email) {
      throw new UnauthorizedException('Tài khoản không thể đăng nhập bằng mã email');
    }
    if (!user.emailVerified) await this.usersRepository.updateUser(user.id, { emailVerified: true });
    return this.buildSession({ ...user, emailVerified: true });
  }

  async verifyStaffMfa(rawInput: unknown, ip = 'unknown'): Promise<AuthSession> {
    const parsed = VerifyStaffMfaInputSchema.safeParse(rawInput);
    if (!parsed.success) throw new BadRequestException('Mã xác thực không hợp lệ');
    const limited = await this.rateLimiter?.incrementWindow?.(`staff-mfa:${ip}`, 15 * 60);
    if (process.env.NODE_ENV === 'production' && !limited) throw new ServiceUnavailableException('Giới hạn xác thực chưa sẵn sàng');
    if (limited && limited.count > 30) throw new ForbiddenException('Quá nhiều lần xác thực');
    const codeHash = createHash('sha256').update(`${parsed.data.challengeId}:${parsed.data.code}:${this.secret}`).digest('hex');
    const userId = await this.usersRepository.consumeMfaChallenge?.(parsed.data.challengeId, codeHash);
    if (!userId) throw new UnauthorizedException('Mã xác thực không hợp lệ hoặc đã hết hạn');
    const user = await this.usersRepository.findById(userId);
    if (!user || !['admin', 'owner'].includes(user.role) || user.status !== 'active') throw new UnauthorizedException('Tài khoản không hợp lệ');
    return this.buildSession(user);
  }

  private async sendVerification(user: StoredUserRecord): Promise<void> {
    if (user.emailVerified) return;
    const token = randomBytes(32).toString('base64url');
    await this.usersRepository.updateUser(user.id, {
      emailVerificationTokenHash: tokenHash(token),
      emailVerificationExpiresAt: new Date(Date.now() + 24 * 3600_000),
    });
    const url = new URL('/account/verify-email', loadEnvironment().webPublicUrl);
    url.searchParams.set('token', token);
    await this.mail.send({ to: user.email, subject: 'Xác minh email Mây & Len', text: `Mở liên kết để xác minh email (hết hạn sau 24 giờ): ${url.toString()}` });
  }

  async resendVerification(rawInput: unknown) {
    const input = ResendVerificationInputSchema.parse(rawInput);
    const user = await this.usersRepository.findByEmail(input.email);
    if (user && !user.emailVerified) await this.sendVerification(user);
    return { message: 'Nếu tài khoản cần xác minh, email hướng dẫn đã được gửi.' };
  }

  async verifyEmail(rawInput: unknown) {
    const { token } = VerifyEmailInputSchema.parse(rawInput);
    const user = await this.usersRepository.consumeToken('emailVerification', tokenHash(token), { emailVerified: true });
    if (!user) throw new BadRequestException('Liên kết xác minh không hợp lệ hoặc đã hết hạn');
    return { verified: true };
  }

  async forgotPassword(rawInput: unknown) {
    const { email } = ForgotPasswordInputSchema.parse(rawInput);
    const user = await this.usersRepository.findByEmail(email);
    if (user && user.status === 'active') {
      const token = randomBytes(32).toString('base64url');
      await this.usersRepository.updateUser(user.id, {
        passwordResetTokenHash: tokenHash(token), passwordResetExpiresAt: new Date(Date.now() + 20 * 60_000),
      });
      const url = new URL('/account/reset-password', loadEnvironment().webPublicUrl);
      url.searchParams.set('token', token);
      await this.mail.send({ to: user.email, subject: 'Đặt lại mật khẩu Mây & Len', text: `Mở liên kết để đặt lại mật khẩu (hết hạn sau 20 phút): ${url.toString()}` });
    }
    return { message: 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.' };
  }

  async resetPassword(rawInput: unknown) {
    const { token, newPassword } = ResetPasswordInputSchema.parse(rawInput);
    const user = await this.usersRepository.consumeToken('passwordReset', tokenHash(token), { passwordHash: hashPassword(newPassword) });
    if (!user) throw new BadRequestException('Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn');
    await this.usersRepository.revokeAllRefreshSessions(user.id);
    return { changed: true };
  }

  async changePassword(userId: string, rawInput: unknown) {
    const { currentPassword, newPassword } = ChangePasswordInputSchema.parse(rawInput);
    const user = await this.usersRepository.findById(userId);
    if (!user || !verifyPassword(currentPassword, user.passwordHash)) throw new UnauthorizedException('Mật khẩu hiện tại không chính xác');
    await this.usersRepository.updateUser(userId, { passwordHash: hashPassword(newPassword), incrementTokenVersion: true });
    await this.usersRepository.revokeAllRefreshSessions(userId);
    return { changed: true };
  }

  async refresh(rawInput: unknown): Promise<AuthSession> {
    const { refreshToken } = RefreshTokenInputSchema.parse(rawInput);
    const claims = this.verifyJwt(refreshToken, 'refresh');
    const user = await this.usersRepository.findById(claims.sub);
    if (!user || user.status !== 'active' || user.tokenVersion !== claims.ver || user.role !== claims.role) throw new UnauthorizedException('Phiên đăng nhập đã bị thu hồi');
    const old = await this.usersRepository.findRefreshSession(claims.jti);
    if (!old || old.userId !== user.id || old.tokenHash !== tokenHash(refreshToken)) throw new UnauthorizedException('Refresh token không hợp lệ');
    if (old.revokedAt) {
      await this.usersRepository.revokeAllRefreshSessions(user.id);
      throw new UnauthorizedException('Phát hiện refresh token đã dùng lại');
    }
    const jti = randomUUID();
    const nextRefresh = this.signJwt({ sub: user.id, email: user.email, role: user.role, type: 'refresh', ver: user.tokenVersion, jti }, REFRESH_TTL_SECONDS);
    const rotated = await this.usersRepository.rotateRefreshSession(claims.jti, tokenHash(refreshToken), {
      jti, userId: user.id, tokenHash: tokenHash(nextRefresh), expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
    });
    if (!rotated) {
      await this.usersRepository.revokeAllRefreshSessions(user.id);
      throw new UnauthorizedException('Phát hiện refresh token đã dùng lại');
    }
    return { accessToken: this.signJwt({ sub: user.id, email: user.email, role: user.role, type: 'access', ver: user.tokenVersion, jti }, ACCESS_TTL_SECONDS), refreshToken: nextRefresh, expiresInSeconds: ACCESS_TTL_SECONDS, user: publicUser(user) };
  }

  async logout(rawInput: unknown) {
    const { refreshToken } = RefreshTokenInputSchema.parse(rawInput);
    const claims = this.verifyJwt(refreshToken, 'refresh');
    await this.usersRepository.revokeRefreshSession(claims.jti);
    return { loggedOut: true };
  }

  async logoutAll(userId: string) {
    await this.usersRepository.updateUser(userId, { incrementTokenVersion: true });
    await this.usersRepository.revokeAllRefreshSessions(userId);
    return { loggedOut: true };
  }

  async listUsers(): Promise<{ items: UserProfile[] }> {
    const items = await this.usersRepository.findAll();
    return { items };
  }

  async getArtisanName(id: string): Promise<string> {
    const user = /^[a-fA-F0-9]{24}$/.test(id) ? await this.usersRepository.findById(id) : null;
    if (!user || user.role !== 'artisan' || user.status !== 'active') {
      throw new BadRequestException('Thợ thủ công được chọn không hợp lệ');
    }
    return user.fullName;
  }

  async getDeliveryName(id: string): Promise<string> {
    const user = /^[a-fA-F0-9]{24}$/.test(id) ? await this.usersRepository.findById(id) : null;
    if (!user || user.role !== 'delivery' || user.status !== 'active') {
      throw new BadRequestException('Nhân viên giao hàng được chọn không hợp lệ');
    }
    return user.fullName;
  }

  async getAddresses(id: string) {
    return { items: await this.usersRepository.listAddresses?.(id) ?? [] };
  }

  async addAddress(id: string, body: unknown) {
    const parsed = SavedAddressInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message);
    const address = { ...parsed.data, id: randomUUID() };
    if (!await this.usersRepository.addAddress?.(id, address)) {
      throw new ConflictException('Sổ địa chỉ đã đủ 8 địa chỉ');
    }
    return address;
  }

  async removeAddress(id: string, addressId: string) {
    if (!await this.usersRepository.removeAddress?.(id, addressId)) {
      throw new NotFoundException('Không tìm thấy địa chỉ');
    }
    return { deleted: true };
  }
}
