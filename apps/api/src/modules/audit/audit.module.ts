import { BadRequestException, Controller, Get, Headers, Inject, Injectable, Module, OnModuleInit, Query } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';

@Injectable()
class AuditService implements OnModuleInit {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  async onModuleInit() {
    await this.connection.db!.collection('business_audit').createIndex({ at: -1, action: 1 });
  }
  async list(rawLimit?: string, action?: string) {
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || action && !/^[A-Z_]{3,60}$/.test(action)) {
      throw new BadRequestException('Bộ lọc nhật ký không hợp lệ');
    }
    const items = await this.connection.db!.collection('business_audit')
      .find(action ? { action } : {}).sort({ at: -1, _id: -1 }).limit(limit).toArray();
    return { items };
  }
}

@Controller('audit')
class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService,
    @Inject(AuthService) private readonly auth: AuthService) {}
  @Get()
  async list(@Headers('authorization') authorization?: string, @Query('limit') limit?: string,
    @Query('action') action?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.audit.list(limit, action);
  }
}

@Module({ imports: [AuthModule], providers: [AuditService], controllers: [AuditController] })
export class AuditModule {}
