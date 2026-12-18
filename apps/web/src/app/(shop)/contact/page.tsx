'use client';

import React, { useState } from 'react';
import { CreateSupportTicketSchema } from '@handmade/shared-types';

const api = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';
export default function ContactPage() {
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const parsed = CreateSupportTicketSchema.safeParse(Object.fromEntries(data.entries()));
    if (!parsed.success) { setMessage(parsed.error.issues[0]?.message ?? 'Vui lòng kiểm tra thông tin'); return; }
    setSubmitting(true);
    try {
      const response = await fetch(`${api}/support/tickets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data) });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.message === 'string' ? result.message : 'Gửi yêu cầu thất bại');
      setMessage(`Đã nhận yêu cầu ${result.id}. Vui lòng kiểm tra email xác nhận.`);
      form.reset();
    } catch (error) { setMessage((error as Error).message); }
    finally { setSubmitting(false); }
  }
  return <div className="container" style={{ maxWidth: 720, padding: '48px 20px' }}>
    <h1>Liên hệ Mây &amp; Len</h1>
    <p>Gửi câu hỏi hoặc khiếu nại. Chúng tôi phản hồi qua email. Địa chỉ: 24 Trần Phú, Đà Lạt.</p>
    <form onSubmit={submit} className="admin-card" style={{ display: 'grid', gap: 16, padding: 24 }}>
      <label>Họ tên<input name="name" required minLength={2} maxLength={120} /></label>
      <label>Email<input name="email" type="email" required /></label>
      <label>Loại yêu cầu<select name="type"><option value="CONTACT">Liên hệ</option><option value="COMPLAINT">Khiếu nại</option></select></label>
      <label>Chủ đề<input name="subject" required minLength={5} maxLength={180} /></label>
      <label>Mã đơn hàng (nếu có)<input name="orderCode" maxLength={40} /></label>
      <label>Nội dung<textarea name="message" required minLength={10} maxLength={5000} rows={6} /></label>
      <button className="btn btn-primary" type="submit" disabled={submitting}>{submitting ? 'Đang gửi…' : 'Gửi yêu cầu'}</button>
      {message && <p role="status">{message}</p>}
    </form>
  </div>;
}
