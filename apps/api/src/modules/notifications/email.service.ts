import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Model } from 'mongoose';
import nodemailer from 'nodemailer';
import type { EmailTemplateKind } from '@handmade/shared-types';
import { loadEnvironment } from '../../config/environment.js';
import { EmailLog, type EmailLogDocument } from './email-log.schema.js';

export interface EmailMessage { to: string; subject: string; text: string; html: string }
export interface EmailTransportPort { send(message: EmailMessage): Promise<void> }

const developmentKey = randomBytes(32);
function cryptoKey() {
  const secret = loadEnvironment().jwtSecret;
  if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) throw new Error('JWT_SECRET cần ít nhất 32 ký tự để mã hóa email outbox');
  return secret ? createHash('sha256').update(secret).digest() : developmentKey;
}
function encrypt(message: EmailMessage): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cryptoKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(message), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}
function decrypt(raw: string): EmailMessage {
  const bytes = Buffer.from(raw, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', cryptoKey(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')) as EmailMessage;
}

@Injectable()
export class ProviderEmailTransport implements EmailTransportPort {
  readonly testOutbox: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    const config = loadEnvironment();
    if (process.env.NODE_ENV !== 'production' || config.emailProvider === 'console') {
      if (process.env.NODE_ENV === 'production') throw new Error('EMAIL_PROVIDER chưa được cấu hình');
      this.testOutbox.push(message);
      return;
    }
    if (!config.emailFrom) throw new Error('EMAIL_FROM chưa được cấu hình');
    if (config.emailProvider === 'resend') {
      if (!config.resendApiKey) throw new Error('RESEND_API_KEY chưa được cấu hình');
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.emailFrom, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`Resend HTTP ${response.status}`);
      return;
    }
    if (!config.smtpHost || !config.smtpUser || !config.smtpPass || !Number.isInteger(config.smtpPort)) {
      throw new Error('SMTP chưa được cấu hình đầy đủ');
    }
    const mailer = nodemailer.createTransport({ host: config.smtpHost, port: config.smtpPort,
      secure: config.smtpPort === 465, requireTLS: config.smtpPort !== 465,
      auth: { user: config.smtpUser, pass: config.smtpPass }, connectionTimeout: 10000 });
    await mailer.sendMail({ from: config.emailFrom, ...message });
    mailer.close();
  }
}

@Injectable()
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    @InjectModel(EmailLog.name) private readonly logs: Model<EmailLogDocument>,
    @Inject(ProviderEmailTransport) private readonly transport: ProviderEmailTransport,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.retryPending().catch((error) => this.logger.error((error as Error).message)); }, 60_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async enqueue(kind: EmailTemplateKind, message: EmailMessage): Promise<void> {
    const log = await this.logs.create({ kind, to: message.to, subject: message.subject,
      encryptedPayload: encrypt(message), status: 'PENDING', attempts: 0, nextAttemptAt: new Date() });
    if (process.env.NODE_ENV === 'test') await this.deliver(String(log._id));
    else queueMicrotask(() => { void this.deliver(String(log._id)).catch((error) => this.logger.error((error as Error).message)); });
  }

  async retryPending(): Promise<number> {
    const now = new Date();
    const docs = await this.logs.find({ status: { $in: ['PENDING', 'FAILED'] }, attempts: { $lt: 3 },
      nextAttemptAt: { $lte: now }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lt: now } }] })
      .sort({ nextAttemptAt: 1 }).limit(20).lean().exec();
    for (const doc of docs) await this.deliver(String(doc._id));
    return docs.length;
  }

  async deliver(id: string): Promise<void> {
    const now = new Date();
    const doc = await this.logs.findOneAndUpdate({ _id: id, status: { $in: ['PENDING', 'FAILED'] }, attempts: { $lt: 3 },
      nextAttemptAt: { $lte: now }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lt: now } }] },
    { $set: { leaseUntil: new Date(now.getTime() + 30_000) }, $inc: { attempts: 1 } }, { new: true }).lean().exec();
    if (!doc) return;
    try {
      await this.transport.send(decrypt(doc.encryptedPayload));
      await this.logs.updateOne({ _id: id }, { $set: { status: 'SENT', sentAt: new Date() },
        $unset: { leaseUntil: true, lastError: true } }).exec();
    } catch (error) {
      const backoff = [60_000, 5 * 60_000, 15 * 60_000][Math.min(doc.attempts - 1, 2)]!;
      await this.logs.updateOne({ _id: id }, { $set: { status: 'FAILED',
        lastError: String((error as Error).message).slice(0, 300), nextAttemptAt: new Date(Date.now() + backoff) },
        $unset: { leaseUntil: true } }).exec();
    }
  }
}
