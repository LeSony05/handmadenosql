import type { OrderDetail } from '@handmade/shared-types';
import { describe, expect, it } from 'vitest';
import { renderEmail } from './email-templates.js';

const order = { orderCode: 'ML-TEST', totalVnd: 98000, shippingFeeVnd: 30000, discountVnd: 0,
  shippingAddress: { recipientName: '<script>alert(1)</script>' },
  items: [{ productName: '<img src=x onerror=alert(1)>', quantity: 1, lineTotalVnd: 68000,
    customOptions: { engravedName: '<b>hack</b>' } }],
  shipping: { trackingNumber: 'ABC-123', carrierName: 'Mây & Len' },
} as OrderDetail;

describe('Vietnamese transactional email templates', () => {
  it.each(['verify-email', 'reset-password', 'order-confirmation', 'payment-update', 'shipping-update'] as const)(
    'renders %s with responsive HTML and escaped user content', (kind) => {
      const rendered = renderEmail(kind, { name: '<script>alert(1)</script>', order,
        url: 'https://example.invalid/verify?token=abc&kind=mail', status: 'SHIPPING',
        trackingUrl: 'https://example.invalid/orders/track?code=ML-TEST' });
      expect(rendered.subject).toContain('Mây & Len');
      expect(rendered.html).toContain('viewport');
      expect(rendered.html).not.toContain('<script>');
      expect(rendered.html).not.toContain('<img src=x');
      expect(rendered.html).not.toContain('<b>hack</b>');
      expect(rendered.text).not.toContain('<script>');
    },
  );
  it('tells the customer that shop delivery has started in Vietnamese', () => {
    const rendered = renderEmail('shipping-update', { order, status: 'SHIPPING',
      trackingUrl: 'https://example.invalid/orders/track?code=ML-TEST' });
    expect(rendered.html).toContain('Đang giao hàng');
    expect(rendered.html).toContain('Xem tiến độ đơn');
  });
});
