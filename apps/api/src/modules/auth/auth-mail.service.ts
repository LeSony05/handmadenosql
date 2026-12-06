import { Inject, Injectable, Optional } from '@nestjs/common';
import { EmailService } from '../notifications/email.service.js';
import { renderEmail } from '../notifications/email-templates.js';

export interface AuthMailMessage {
  to: string;
  subject: string;
  text: string;
}

@Injectable()
export class AuthMailService {
  readonly testOutbox: AuthMailMessage[] = [];

  constructor(@Optional() @Inject(EmailService) private readonly email?: EmailService) {}

  async send(message: AuthMailMessage): Promise<void> {
    if (process.env.NODE_ENV !== 'production') this.testOutbox.push(message);
    if (!this.email) return;
    const kind = message.subject.includes('Xác minh') ? 'verify-email' : 'reset-password';
    const url = message.text.match(/https?:\S+/)?.[0] ?? '';
    const rendered = renderEmail(kind, { url });
    await this.email.enqueue(kind, { to: message.to, ...rendered });
  }
}
