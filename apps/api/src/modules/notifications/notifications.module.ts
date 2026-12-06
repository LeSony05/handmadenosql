import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EmailLog, EmailLogSchema } from './email-log.schema.js';
import { EmailService, ProviderEmailTransport } from './email.service.js';

@Module({ imports: [MongooseModule.forFeature([{ name: EmailLog.name, schema: EmailLogSchema }])],
  providers: [ProviderEmailTransport, EmailService], exports: [EmailService, ProviderEmailTransport] })
export class NotificationsModule {}
