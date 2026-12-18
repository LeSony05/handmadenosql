import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI;
const apply = process.argv.includes('--apply');
if (!uri) throw new Error('Cần MONGODB_URI; mặc định chỉ kiểm tra, thêm --apply để ghi');

await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
try {
  const db = mongoose.connection.db;
  const requests = db.collection('return_requests');
  const orders = db.collection('don_hang');
  const pending = await requests.find({ items: { $elemMatch: { orderLineIndex: { $exists: false } } } }).toArray();
  if (apply && !(await db.admin().command({ hello: 1 })).setName) {
    throw new Error('Backfill yêu cầu MongoDB replica set để ghi SKU và audit cùng giao dịch');
  }
  let ready = 0;
  let ambiguous = 0;
  let updated = 0;
  for (const request of pending) {
    if (!request.items.some((item) => item.orderLineIndex === undefined)) continue;
    const order = await orders.findOne({ orderCode: request.orderCode }, { projection: { items: 1 } });
    const items = [];
    let safe = Boolean(order && Array.isArray(request.items));
    for (const item of request.items ?? []) {
      if (item.orderLineIndex !== undefined) { items.push(item); continue; }
      const matches = (order?.items ?? []).map((line, index) => ({ line, index }))
        .filter(({ line }) => line.productSlug === item.productSlug &&
          (!item.variantSku || line.variantSku === item.variantSku));
      if (matches.length !== 1) { safe = false; break; }
      items.push({ ...item, variantSku: matches[0].line.variantSku, orderLineIndex: matches[0].index });
    }
    if (!safe) {
      ambiguous++;
      process.stdout.write(`Cần kiểm tra thủ công: ${String(request._id)} / ${request.orderCode}\n`);
      continue;
    }
    ready++;
    if (!apply) continue;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const result = await requests.updateOne({ _id: request._id, items: request.items }, { $set: { items } }, { session });
        if (result.modifiedCount !== 1) throw new Error(`Yêu cầu ${String(request._id)} đã thay đổi; chạy lại`);
        await db.collection('business_audit').insertOne({ action: 'RETURN_SKU_BACKFILL', actorId: 'migration',
          targetType: 'return_request', targetId: String(request._id), before: { items: request.items },
          after: { items }, reason: 'Gắn SKU đã mua cho yêu cầu sau bán cũ', at: new Date() }, { session });
      });
    } finally { await session.endSession(); }
    updated++;
  }
  process.stdout.write(`Tổng ${pending.length}; có thể gắn dòng hàng và SKU ${ready}; cần kiểm tra ${ambiguous}; đã cập nhật ${updated}.\n`);
} finally {
  await mongoose.disconnect();
}
