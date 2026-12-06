import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  LoginInputSchema,
  RegisterInputSchema,
  SavedAddressInputSchema,
  type AuthSession,
  type UserProfile,
  type UserRole,
} from '@handmade/shared-types';
import { USERS_REPOSITORY, type UsersRepositoryPort } from './users.repository.js';

export interface JwtClaims {
  sub: string;
  email: string;
  role: UserRole;
  type: 'access' | 'refresh';
  exp: number;
}

const ACCESS_TTL_SECONDS = 3600;
const REFRESH_TTL_SECONDS = 7 * 24 * 3600;
export const DEMO_ADMIN_PASSWORD = 'handmade_admin_2026';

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
  ) {
    const configuredSecret = process.env.JWT_SECRET;
    if (process.env.NODE_ENV === 'production' && (configuredSecret?.length ?? 0) < 32) {
      throw new Error('Production requires JWT_SECRET with at least 32 characters');
    }
    this.secret = configuredSecret ?? 'handmade-nosql-dev-jwt-secret';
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

  verifyAccessToken(token: string): JwtClaims {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('Token không hợp lệ');
    }
    const [header, payload, signature] = parts as [string, string, string];
    const expectedSig = createHmac('sha256', this.secret)
      .update(`${header}.${payload}`)
      .digest('base64url');

    if (signature !== expectedSig) {
      throw new UnauthorizedException('Chữ ký token không hợp lệ');
    }

    const decoded = JSON.parse(base64UrlDecode(payload)) as JwtClaims;
    if (decoded.type !== 'access') {
      throw new UnauthorizedException('Cần sử dụng access token');
    }
    if (decoded.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Token đã hết hạn');
    }
    return decoded;
  }

  authenticate(authorization: string | undefined, ...roles: UserRole[]): JwtClaims {
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException('Thiếu access token');
    const claims = this.verifyAccessToken(authorization.slice(7).trim());
    if (roles.length && !roles.includes(claims.role)) throw new ForbiddenException('Không đủ quyền truy cập');
    return claims;
  }

  private buildSession(user: UserProfile): AuthSession {
    const accessToken = this.signJwt(
      { sub: user.id, email: user.email, role: user.role, type: 'access' },
      ACCESS_TTL_SECONDS,
    );
    const refreshToken = this.signJwt(
      { sub: user.id, email: user.email, role: user.role, type: 'refresh' },
      REFRESH_TTL_SECONDS,
    );
    return {
      accessToken,
      refreshToken,
      expiresInSeconds: ACCESS_TTL_SECONDS,
      user,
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

    const { passwordHash: _p, ...profile } = created;
    return this.buildSession(profile);
  }

  async login(rawInput: unknown): Promise<AuthSession> {
    const parsed = LoginInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Thông tin đăng nhập không hợp lệ',
      });
    }

    const found = await this.usersRepository.findByEmail(parsed.data.email);
    if (!found || found.status !== 'active' ||
      (process.env.NODE_ENV === 'production' && found.role === 'admin' && parsed.data.password === DEMO_ADMIN_PASSWORD) ||
      !verifyPassword(parsed.data.password, found.passwordHash)) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }

    const { passwordHash: _p, ...profile } = found;
    return this.buildSession(profile);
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
