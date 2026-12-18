import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI;
const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
const apply = process.argv.includes('--apply');
if (!uri || !email) throw new Error('Cần MONGODB_URI và OWNER_EMAIL để chọn đúng tài khoản');

await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
try {
  const db = mongoose.connection.db;
  const users = db.collection('nguoi_dung');
  const target = await users.findOne({ email }, { projection: { role: 1, email: 1 } });
  if (!target || !['admin', 'owner'].includes(target.role)) {
    throw new Error('Tài khoản được chọn không phải quản trị viên hiện hữu');
  }
  const legacyAdmins = await users.countDocuments({ role: 'admin' });
  if (target.role === 'admin' && legacyAdmins !== 1) {
    throw new Error('Cần rà soát thủ công vì có nhiều tài khoản admin cũ');
  }
  if (!apply || target.role === 'owner') {
    process.stdout.write(`${target.role === 'owner' ? 'Đã là owner' : 'Sẵn sàng chuyển admin sang owner'}; ${apply ? 'không có thay đổi' : 'chạy --apply để thực hiện'}\n`);
  } else {
    const hello = await db.admin().command({ hello: 1 });
    if (!hello.setName) throw new Error('Migration quyền yêu cầu MongoDB replica set');
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const updated = await users.updateOne({ _id: target._id, email, role: 'admin' },
          { $set: { role: 'owner' }, $inc: { tokenVersion: 1 } }, { session });
        if (updated.modifiedCount !== 1) throw new Error('Tài khoản đã thay đổi, chạy lại dry-run');
        await db.collection('auth_refresh_sessions').updateMany({ userId: String(target._id), revokedAt: { $exists: false } },
          { $set: { revokedAt: new Date() } }, { session });
        await db.collection('business_audit').insertOne({ action: 'OWNER_MIGRATION', actorId: 'migration',
          targetType: 'user', targetId: String(target._id), before: { role: 'admin' }, after: { role: 'owner' },
          reason: 'Chuyển tài khoản quản trị hợp lệ theo SPEC v2', at: new Date() }, { session });
      });
      process.stdout.write('Đã chuyển owner và thu hồi các phiên cũ.\n');
    } finally {
      await session.endSession();
    }
  }
} finally {
  await mongoose.disconnect();
}
