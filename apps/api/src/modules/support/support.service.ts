import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { CreateSupportTicketSchema, SupportTicketStatusSchema, type SupportTicket } from '@handmade/shared-types';
import { EmailService } from '../notifications/email.service.js';
import { SupportTicketRecord, type SupportTicketDocument } from './support-ticket.schema.js';

function present(doc: SupportTicketRecord & { _id: unknown }): SupportTicket {
  return { id: String(doc._id), name: doc.name, email: doc.email, type: doc.type,
    subject: doc.subject, message: doc.message, orderCode: doc.orderCode, status: doc.status,
    createdAt: new Date(doc.createdAt).toISOString(), updatedAt: new Date(doc.updatedAt).toISOString() };
}
@Injectable()
export class SupportService {
  constructor(@InjectModel(SupportTicketRecord.name) private readonly model: Model<SupportTicketDocument>,
    @Inject(EmailService) private readonly email: EmailService) {}

  async create(raw: unknown): Promise<SupportTicket> {
    const parsed = CreateSupportTicketSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    const doc = await this.model.create({ ...parsed.data, email: parsed.data.email.toLowerCase() });
    const ticket = present(doc);
    const text = `Chào ${ticket.name}, Mây & Len đã nhận yêu cầu ${ticket.id}: ${ticket.subject}. Chúng tôi sẽ phản hồi qua email này.`;
    await this.email.enqueue('support-confirmation', { to: ticket.email, subject: `Mây & Len đã nhận yêu cầu ${ticket.id}`,
      text, html: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` });
    return ticket;
  }

  async list(): Promise<SupportTicket[]> {
    const docs = await this.model.find().sort({ createdAt: -1 }).limit(200).lean().exec();
    return docs.map((doc) => present(doc as SupportTicketRecord & { _id: unknown }));
  }

  async updateStatus(id: string, raw: unknown): Promise<SupportTicket> {
    const parsed = SupportTicketStatusSchema.safeParse((raw as { status?: unknown })?.status);
    if (!parsed.success) throw new BadRequestException('Trạng thái phiếu không hợp lệ');
    if (!/^[0-9a-f]{24}$/i.test(id)) throw new NotFoundException();
    const doc = await this.model.findByIdAndUpdate(id, { $set: { status: parsed.data } }, { new: true }).lean().exec();
    if (!doc) throw new NotFoundException();
    return present(doc as SupportTicketRecord & { _id: unknown });
  }
}
