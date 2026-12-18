import { Module, OnModuleInit, Inject } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthController } from './auth.controller.js';
import { AuthService, hashPassword, verifyPassword } from './auth.service.js';
import { User, UserSchema } from './user.schema.js';
import { AuthMailService } from './auth-mail.service.js';
import { EmailLoginService } from './email-login.service.js';
import { loadEnvironment } from '../../config/environment.js';
import { RedisModule } from '../../database/redis/redis.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import {
  MongooseUsersRepository,
  USERS_REPOSITORY,
  type UsersRepositoryPort,
} from './users.repository.js';

@Module({
  imports: [RedisModule, NotificationsModule, MongooseModule.forFeature([{ name: User.name, schema: UserSchema }])],
  controllers: [AuthController],
  providers: [
    MongooseUsersRepository,
    {
      provide: USERS_REPOSITORY,
      useExisting: MongooseUsersRepository,
    },
    AuthService,
    AuthMailService,
    EmailLoginService,
  ],
  exports: [AuthService, USERS_REPOSITORY],
})
export class AuthModule implements OnModuleInit {
  constructor(
    @Inject(USERS_REPOSITORY)
    private readonly usersRepository: UsersRepositoryPort,
  ) {}

  async onModuleInit(): Promise<void> {
    const production = process.env.NODE_ENV === 'production';
    const config = loadEnvironment();
    const email = config.adminEmail?.trim().toLowerCase() || (production ? '' : 'admin@mayvalen.vn');
    const password = config.adminPassword ?? '';
    if (process.env.SKIP_CATALOG_SEED === 'true' || !email || password.length < 12) return;
    try {
      const existingAdmin = await this.usersRepository.findByEmail(email);
      if (!existingAdmin) {
        await this.usersRepository.create({
          fullName: 'An Nguyễn (Quản trị viên)',
          email,
          passwordHash: hashPassword(password),
          phone: '0901234567',
          role: 'owner',
        });
      } else if (!production && !verifyPassword(password, existingAdmin.passwordHash)) {
        await this.usersRepository.updateUser(existingAdmin.id, { passwordHash: hashPassword(password), incrementTokenVersion: true });
        await this.usersRepository.revokeAllRefreshSessions(existingAdmin.id);
      }
    } catch {
      // ignore seed errors in isolated tests
    }
  }
}
