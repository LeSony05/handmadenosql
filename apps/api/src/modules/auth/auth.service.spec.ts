import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService, hashPassword, verifyPassword } from './auth.service.js';
import type { UsersRepositoryPort } from './users.repository.js';

class InMemoryUsersRepository implements UsersRepositoryPort {
  private users: Array<{
    id: string;
    fullName: string;
    email: string;
    passwordHash: string;
    phone?: string;
    role: 'customer' | 'admin';
    status: 'active' | 'blocked';
    createdAt: string;
  }> = [];

  async findByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findById(id: string) {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findAll() {
    return this.users.map(({ passwordHash: _p, ...rest }) => rest);
  }

  async create(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    phone?: string;
    role: 'customer' | 'admin';
  }) {
    const existing = await this.findByEmail(input.email);
    if (existing) {
      throw new ConflictException('Email đã được đăng ký');
    }
    const created = {
      id: `user-${this.users.length + 1}`,
      ...input,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    this.users.push(created);
    return created;
  }
}

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    service = new AuthService(new InMemoryUsersRepository());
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

    const verified = service.verifyAccessToken(session.accessToken);
    expect(verified.sub).toBe(session.user.id);
    expect(verified.role).toBe('customer');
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
    });
    expect(loggedIn.user.fullName).toBe('Thu Hà');

    const normalized = await service.login({ email: 'THUHA@EMAIL.COM', password: 'password123' });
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
