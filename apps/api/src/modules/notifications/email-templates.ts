import { orderStatusLabel, type EmailTemplateKind, type OrderDetail } from '@handmade/shared-types';

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

type TemplateInput = {
  name?: string; url?: string; order?: OrderDetail; status?: string; trackingUrl?: string;
};

export function renderEmail(kind: EmailTemplateKind, input: TemplateInput) {
  const name = input.name || input.order?.shippingAddress.recipientName || 'bạn';
  const code = input.order?.orderCode ?? '';
  const amount = input.order ? `${input.order.totalVnd.toLocaleString('vi-VN')}đ` : '';
  let subject = '';
  let content = '';
  switch (kind) {
    case 'verify-email':
      subject = 'Xác minh tài khoản Mây & Len';
      content = `<p>Chào ${escapeHtml(name)}, vui lòng <a href="${escapeHtml(input.url)}">xác minh email</a> trong 24 giờ.</p>`;
      break;
    case 'reset-password':
      subject = 'Đặt lại mật khẩu Mây & Len';
      content = `<p>Chào ${escapeHtml(name)}, <a href="${escapeHtml(input.url)}">đặt lại mật khẩu</a> trong 20 phút. Nếu bạn không yêu cầu, hãy bỏ qua thư này.</p>`;
      break;
    case 'order-confirmation': {
      subject = `Đã nhận đơn hàng ${code} · Mây & Len`;
      const lines = (input.order?.items ?? []).map((item) => `<li>${escapeHtml(item.productName)} × ${item.quantity} — ${item.lineTotalVnd.toLocaleString('vi-VN')}đ${
        item.customOptions ? ` · Cá nhân hóa: ${escapeHtml(Object.values(item.customOptions).filter(Boolean).join(', '))}` : ''}</li>`).join('');
      content = `<p>Chào ${escapeHtml(name)}, Mây & Len đã nhận đơn <strong>${escapeHtml(code)}</strong>.</p><ul>${lines}</ul>
        <p>Phí vận chuyển: ${(input.order?.shippingFeeVnd ?? 0).toLocaleString('vi-VN')}đ. ${input.order?.voucherCode ? `Voucher: ${escapeHtml(input.order.voucherCode)}.` : ''} Giảm giá: ${(input.order?.discountVnd ?? 0).toLocaleString('vi-VN')}đ.
        Tổng thanh toán: <strong>${amount}</strong>.</p><p><a href="${escapeHtml(input.trackingUrl)}">Theo dõi đơn hàng</a></p>`;
      break;
    }
    case 'payment-update':
      subject = `Thanh toán đơn ${code} · Mây & Len`;
      content = `<p>Đơn ${escapeHtml(code)}: ${input.status === 'PAID' ? 'Thanh toán VNPAY thành công' :
        input.status === 'EXPIRED' ? 'Đơn đã hết hạn thanh toán' : 'Trạng thái thanh toán đã thay đổi'}.</p>
        <p>Tổng tiền: ${amount}. <a href="${escapeHtml(input.trackingUrl)}">Theo dõi đơn</a></p>`;
      break;
    case 'shipping-update':
      subject = `Cập nhật giao hàng ${code} · Mây & Len`;
      content = `<p>Đơn ${escapeHtml(code)}: ${escapeHtml(orderStatusLabel(input.status ?? ''))}.</p>
        ${input.order?.craftingAssignedTo?.artisanName ? `<p>Thợ phụ trách: ${escapeHtml(input.order.craftingAssignedTo.artisanName)}</p>` : ''}
        ${input.order?.craftingAssignedTo?.progressPhotoUrl && /^https?:\/\//i.test(input.order.craftingAssignedTo.progressPhotoUrl) ? `<p><a href="${escapeHtml(input.order.craftingAssignedTo.progressPhotoUrl)}">Xem ảnh tiến độ</a></p>` : ''}
        ${input.order?.shipping?.trackingNumber ? `<p>Mã vận đơn: ${escapeHtml(input.order.shipping.trackingNumber)} · ${escapeHtml(input.order.shipping.carrierName)}</p>` : ''}
        ${input.order?.shipping?.lastDeliveryFailureReason ? `<p>Lý do giao chưa thành công: ${escapeHtml(input.order.shipping.lastDeliveryFailureReason)}</p>` : ''}
        <p><a href="${escapeHtml(input.trackingUrl)}">Xem tiến độ đơn</a></p>`;
  }
  const html = `<!doctype html><html lang="vi"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
    <body style="margin:0;background:#fff8f3;font:16px/1.5 system-ui,sans-serif;color:#35271f">
    <main style="max-width:600px;margin:24px auto;padding:24px;background:#fff;border-radius:16px">
    <h1 style="color:#b54b3c">Mây & Len</h1>${content}<p style="font-size:13px;color:#766b65">Cảm ơn bạn đã đồng hành cùng Mây & Len.</p></main></body></html>`;
  const text = `${html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()} ${input.url ?? input.trackingUrl ?? ''}`;
  return { subject, html, text };
}
