import { ConflictException, UnauthorizedException } from '@nestjs/common';
import type { AuthSession } from '@handmade/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService, hashPassword, verifyPassword } from './auth.service.js';
import { AuthMailService } from './auth-mail.service.js';
import type { StoredRefreshSession, StoredUserRecord, UsersRepositoryPort } from './users.repository.js';

class InMemoryUsersRepository implements UsersRepositoryPort {
  private users: StoredUserRecord[] = [];
  private sessions = new Map<string, StoredRefreshSession>();

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findAll() {
    return this.users.map(({ id, fullName, email, phone, role, status, emailVerified, createdAt }) => ({ id, fullName, email, phone, role, status, emailVerified, createdAt }));
  }

  async updateUser(id: string, patch: Parameters<UsersRepositoryPort['updateUser']>[1]) {
    const user = await this.findById(id);
    if (!user) return null;
    const { incrementTokenVersion, ...fields } = patch;
    Object.assign(user, fields);
    if (incrementTokenVersion) user.tokenVersion++;
    return { ...user };
  }

  async consumeToken(kind: 'emailVerification' | 'passwordReset', hash: string, patch: Partial<Pick<StoredUserRecord, 'passwordHash' | 'emailVerified'>>) {
    const tokenField = kind === 'emailVerification' ? 'emailVerificationTokenHash' : 'passwordResetTokenHash';
    const expiresField = kind === 'emailVerification' ? 'emailVerificationExpiresAt' : 'passwordResetExpiresAt';
    const user = this.users.find((item) => item[tokenField] === hash && (item[expiresField]?.getTime() ?? 0) > Date.now());
    if (!user) return null;
    Object.assign(user, patch);
    delete user[tokenField];
    delete user[expiresField];
    if (kind === 'passwordReset') user.tokenVersion++;
    return { ...user };
  }

  async createRefreshSession(session: StoredRefreshSession) { this.sessions.set(session.jti, session); }
  async findRefreshSession(jti: string) { return this.sessions.get(jti) ?? null; }
  async rotateRefreshSession(oldJti: string, hash: string, next: StoredRefreshSession) {
    const old = this.sessions.get(oldJti);
    if (!old || old.revokedAt || old.tokenHash !== hash) return false;
    old.revokedAt = new Date();
    this.sessions.set(next.jti, next);
    return true;
  }
  async revokeRefreshSession(jti: string) { const session = this.sessions.get(jti); if (session) session.revokedAt = new Date(); }
  async revokeAllRefreshSessions(userId: string) { for (const session of this.sessions.values()) if (session.userId === userId) session.revokedAt = new Date(); }

  async create(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    phone?: string;
    role: 'customer' | 'artisan' | 'admin';
  }) {
    const existing = await this.findByEmail(input.email);
    if (existing) {
      throw new ConflictException('Email đã được đăng ký');
    }
    const created = {
      id: `user-${this.users.length + 1}`,
      ...input,
      status: 'active' as const,
      emailVerified: false,
      tokenVersion: 0,
      createdAt: new Date().toISOString(),
    };
    this.users.push(created);
    return created;
  }
}

describe('AuthService', () => {
  let service: AuthService;
  let repository: InMemoryUsersRepository;
  let mail: AuthMailService;

  beforeEach(() => {
    repository = new InMemoryUsersRepository();
    mail = new AuthMailService();
    service = new AuthService(repository, mail);
  });

  it('uses a different salt for each password hash and rejects malformed hashes', () => {
    const first = hashPassword('password123');
    const second = hashPassword('password123');
    expect(first).not.toBe(second);
    expect(verifyPassword('password123', first)).toBe(true);
    expect(verifyPassword('wrong-password', first)).toBe(false);
    expect(verifyPassword('password123', 'invalid')).toBe(false);
  });

  it('registers a customer, hashes the password, and issues JWT access and refresh tokens', async () => {
    const session = await service.register({
      fullName: 'An Nguyễn',
      email: 'an.nguyen@email.com',
      password: 'password123',
      phone: '0901234567',
    });

    expect(session.user.email).toBe('an.nguyen@email.com');
    expect(session.user.role).toBe('customer');
    expect(session.accessToken.split('.')).toHaveLength(3);
    expect(session.refreshToken.split('.')).toHaveLength(3);

    const verified = await service.verifyAccessToken(session.accessToken);
    expect(verified.sub).toBe(session.user.id);
    expect(verified.role).toBe('customer');
  });

  it('rotates refresh tokens, detects reuse, and revokes sessions on logout', async () => {
    const first = await service.register({ fullName: 'Minh Anh', email: 'minh@example.com', password: 'password123' });
    const second = await service.refresh({ refreshToken: first.refreshToken });
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(service.refresh({ refreshToken: first.refreshToken })).rejects.toThrow(UnauthorizedException);
    await expect(service.refresh({ refreshToken: second.refreshToken })).rejects.toThrow(UnauthorizedException);
    const third = await service.login({ email: 'minh@example.com', password: 'password123' }) as AuthSession;
    await service.logout({ refreshToken: third.refreshToken });
    await expect(service.refresh({ refreshToken: third.refreshToken })).rejects.toThrow(UnauthorizedException);
  });

  it('verifies email once, expires tokens, and resets password once', async () => {
    const first = await service.register({ fullName: 'Minh Anh', email: 'minh@example.com', password: 'password123' });
    const verificationToken = new URL(mail.testOutbox[0]!.text.match(/https?:\S+/)![0]).searchParams.get('token')!;
    expect(await service.verifyEmail({ token: verificationToken })).toEqual({ verified: true });
    await expect(service.verifyEmail({ token: verificationToken })).rejects.toThrow();
    expect((await repository.findById(first.user.id))?.emailVerified).toBe(true);
    await service.forgotPassword({ email: first.user.email });
    const resetToken = new URL(mail.testOutbox[1]!.text.match(/https?:\S+/)![0]).searchParams.get('token')!;
    expect(await service.resetPassword({ token: resetToken, newPassword: 'newpassword123' })).toEqual({ changed: true });
    await expect(service.resetPassword({ token: resetToken, newPassword: 'newpassword123' })).rejects.toThrow();
    await expect(service.verifyAccessToken(first.accessToken)).rejects.toThrow(UnauthorizedException);
    await expect(service.login({ email: first.user.email, password: 'password123' })).rejects.toThrow(UnauthorizedException);
    expect((await service.login({ email: first.user.email, password: 'newpassword123' }) as AuthSession).user.id).toBe(first.user.id);
    const expired = await service.forgotPassword({ email: first.user.email });
    expect(expired.message).toContain('Nếu email tồn tại');
    const user = await repository.findById(first.user.id);
    await repository.updateUser(first.user.id, { passwordResetExpiresAt: new Date(Date.now() - 1000) });
    const expiredToken = new URL(mail.testOutbox[2]!.text.match(/https?:\S+/)![0]).searchParams.get('token')!;
    await expect(service.resetPassword({ token: expiredToken, newPassword: 'anotherpassword123' })).rejects.toThrow();
    expect(user?.emailVerified).toBe(true);
  });

  it('logs in with valid credentials and rejects wrong passwords', async () => {
    await service.register({
      fullName: 'Thu Hà',
      email: 'thuha@email.com',
      password: 'password123',
    });

    const loggedIn = await service.login({
      email: 'thuha@email.com',
      password: 'password123',
    }) as AuthSession;
    expect(loggedIn.user.fullName).toBe('Thu Hà');

    const normalized = await service.login({ email: 'THUHA@EMAIL.COM', password: 'password123' }) as AuthSession;
    expect(normalized.user.id).toBe(loggedIn.user.id);

    await expect(service.register({
      fullName: 'Trùng email', email: 'THUHA@EMAIL.COM', password: 'password123',
    })).rejects.toThrow(ConflictException);

    await expect(service.register({
      fullName: 'Sai email', email: 'khong-phai-email', password: 'password123',
    })).rejects.toThrow();

    await expect(
      service.login({
        email: 'thuha@email.com',
        password: 'wrong-password',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
