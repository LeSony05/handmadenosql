import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { loadEnvironment } from '../../config/environment.js';

export interface AuthMailMessage {
  to: string;
  subject: string;
  text: string;
}

@Injectable()
export class AuthMailService {
  readonly testOutbox: AuthMailMessage[] = [];

  async send(message: AuthMailMessage): Promise<void> {
    const { resendApiKey, emailFrom } = loadEnvironment();
    if (!resendApiKey || !emailFrom) {
      if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Dịch vụ email chưa được cấu hình');
      this.testOutbox.push(message);
      return;
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'may-va-len-api/1.0',
      },
      body: JSON.stringify({ from: emailFrom, to: [message.to], subject: message.subject, text: message.text }),
    });
    if (!response.ok) throw new ServiceUnavailableException('Không thể gửi email lúc này');
  }
}
