import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SupportTicketRecord, SupportTicketRecordSchema } from './support-ticket.schema.js';
import { SupportService } from './support.service.js';
import { SupportController } from './support.controller.js';

@Module({ imports: [AuthModule, NotificationsModule, MongooseModule.forFeature([{ name: SupportTicketRecord.name, schema: SupportTicketRecordSchema }])],
  providers: [SupportService], controllers: [SupportController] })
export class SupportModule {}
