import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('Cần MONGODB_URI để tạo dữ liệu mẫu.');
const host = new URL(uri).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host) || process.env.NODE_ENV === 'production') {
  throw new Error('Chỉ được tạo dữ liệu mẫu trong MongoDB local.');
}

const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const items = [
    { productId: 'seed-1', productSlug: 'len-milk-cotton-125g', productCode: 'LEN-001',
      productName: '[DEMO] Len Milk Cotton 125g', variantSku: 'LEN-001-CORAL-125',
      variantLabel: 'San hô · 125g', unitPriceVnd: 68000, quantity: 1, lineTotalVnd: 68000 },
    { productId: 'seed-2', productSlug: 'bo-kit-moc-tulip', productCode: 'KIT-014',
      productName: '[DEMO] Bộ kit móc Tulip', variantSku: 'KIT-014-ROSE',
      variantLabel: 'Hồng phấn · Bộ đầy đủ', unitPriceVnd: 159000, quantity: 1, lineTotalVnd: 159000 },
  ];
  const address = { recipientName: 'Khách hàng DEMO', phone: '0900000000', street: 'Địa chỉ mẫu',
    district: 'Đà Lạt', city: 'Lâm Đồng' };
  const orders = [
    { demoKey: 'admin-demo-cod-order', orderCode: 'ML-DEMO-COD-001', userId: 'demo-customer-local',
      status: 'COMPLETED', paymentMethod: 'COD', paymentStatus: 'PAID', codStatus: 'REMITTED_TO_SHOP',
      codAmountVnd: 98000, codCollectedVnd: 98000, codRemittedVnd: 98000,
      codCollectedAt: yesterday, codRemittedAt: now, items: [items[0]],
      costSnapshots: [{ variantSku: items[0].variantSku, unitCostVnd: 35000, quantity: 1, totalCostVnd: 35000 }],
      subtotalVnd: 68000, shippingFeeVnd: 30000, totalVnd: 98000 },
    { demoKey: 'admin-demo-vnpay-order', orderCode: 'ML-DEMO-VNPAY-002', userId: 'demo-customer-local',
      status: 'COMPLETED', paymentMethod: 'VNPAY_QR', paymentStatus: 'PAID',
      items: [items[1]], costSnapshots: [{ variantSku: items[1].variantSku, unitCostVnd: 85000,
        quantity: 1, totalCostVnd: 85000 }],
      subtotalVnd: 159000, shippingFeeVnd: 30000, totalVnd: 189000 },
  ];
  for (const order of orders) {
    await db.collection('don_hang').updateOne({ demoKey: order.demoKey }, { $setOnInsert: {
      ...order, shippingAddress: address, refundedVnd: 0, inventoryRestored: false,
      statusHistory: [
        { status: 'DELIVERED', timestamp: yesterday.toISOString(), actorRole: 'delivery_staff', note: 'Dữ liệu mẫu' },
        { status: 'COMPLETED', timestamp: now.toISOString(), actorRole: 'admin', note: 'Dữ liệu mẫu' },
      ],
      createdAt: yesterday, updatedAt: now,
    } }, { upsert: true });
  }

  await db.collection('return_requests').updateOne({ demoKey: 'admin-demo-return' }, { $setOnInsert: {
    demoKey: 'admin-demo-return', orderCode: orders[0].orderCode, userId: 'demo-customer-local',
    kind: 'RETURN_EXCHANGE', status: 'PENDING', reason: 'SHOP_ERROR',
    detail: '[DEMO] Khách báo màu len không đúng ảnh và đề nghị đổi hàng.',
    items: [{ productSlug: items[0].productSlug, variantSku: items[0].variantSku,
      orderLineIndex: 0, quantity: 1 }], photoUrls: [], activeKey: 'demo-return:demo-customer-local',
    auditTrail: [{ at: now.toISOString(), actorId: 'demo-customer-local', actorRole: 'customer',
      to: 'PENDING', note: 'Yêu cầu đổi hàng mẫu' }], createdAt: now, updatedAt: now,
  } }, { upsert: true });

  const auditEntries = [
    { demoKey: 'admin-demo-audit-price', action: 'DEMO_PRODUCT_PRICE_UPDATED',
      targetType: 'product', targetId: items[0].productSlug,
      reason: '[DEMO] Minh họa thay đổi giá bán', before: { priceVnd: 65000 }, after: { priceVnd: 68000 } },
    { demoKey: 'admin-demo-audit-stock', action: 'DEMO_STOCK_COUNT_APPROVED',
      targetType: 'inventory', targetId: items[0].variantSku,
      reason: '[DEMO] Minh họa duyệt kiểm kê', before: { stock: 12 }, after: { stock: 10 } },
  ];
  for (const entry of auditEntries) {
    await db.collection('business_audit').updateOne({ demoKey: entry.demoKey }, { $setOnInsert: {
      ...entry, actorId: 'demo-admin-local', at: now,
    } }, { upsert: true });
  }

  console.log('Đã có dữ liệu DEMO:', {
    orders: await db.collection('don_hang').countDocuments({ demoKey: /^admin-demo-/ }),
    returns: await db.collection('return_requests').countDocuments({ demoKey: /^admin-demo-/ }),
    audit: await db.collection('business_audit').countDocuments({ demoKey: /^admin-demo-/ }),
  });
} finally {
  await client.close();
}
