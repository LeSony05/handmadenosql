import { createDecipheriv, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import mongoose from 'mongoose';

function required(name) { const value = process.env[name]; if (!value) throw new Error(`${name} chưa được cấu hình`); return value; }
function run(cmd, args) { return new Promise((resolve, reject) => {
  const handle = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let output = ''; handle.stderr.on('data', (chunk) => { output += chunk.toString().slice(0, 500); });
  handle.on('error', reject); handle.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${cmd} thất bại: ${output.slice(-500)}`)));
}); }
async function downloadLatest(destination) {
  const bucket = required('BACKUP_S3_BUCKET');
  const client = new S3Client({ region: process.env.BACKUP_S3_REGION || 'auto', endpoint: process.env.BACKUP_S3_ENDPOINT || undefined,
    forcePathStyle: Boolean(process.env.BACKUP_S3_ENDPOINT), credentials: {
      accessKeyId: required('BACKUP_S3_ACCESS_KEY_ID'), secretAccessKey: required('BACKUP_S3_SECRET_ACCESS_KEY'),
    } });
  try {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'daily/' }));
    const latest = (page.Contents ?? []).filter((item) => item.Key?.endsWith('.enc'))
      .sort((a, b) => (b.LastModified?.getTime() ?? 0) - (a.LastModified?.getTime() ?? 0))[0];
    if (!latest?.Key) throw new Error('Không có backup daily để khôi phục');
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: latest.Key }));
    if (!object.Body) throw new Error('Object Storage trả backup rỗng');
    await pipeline(object.Body, createWriteStream(destination, { mode: 0o600 }));
    return latest.Key;
  } finally { client.destroy(); }
}

const uri = required('MONGODB_URI');
const database = process.env.MONGODB_DATABASE || decodeURIComponent(new URL(uri).pathname.slice(1));
if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(database)) throw new Error('Tên database không hợp lệ');
const key = Buffer.from(required('BACKUP_ENCRYPTION_KEY'), 'base64');
if (key.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY phải là 32 byte base64');
const tempDb = `handmade_restore_verify_${randomUUID().replaceAll('-', '')}`;
const dir = await mkdtemp(join(tmpdir(), 'handmade-restore-'));
const encrypted = process.argv[2] || join(dir, 'latest.enc');
const archive = join(dir, 'dump.gz');
const config = join(dir, 'mongo.yml');
let connection;
try {
  if (!process.argv[2]) await downloadLatest(encrypted);
  const file = await open(encrypted, 'r');
  let iv; let tag;
  try {
    const size = (await file.stat()).size;
    if (size < 34) throw new Error('Backup mã hóa bị cắt ngắn');
    const header = Buffer.alloc(17); await file.read(header, 0, 17, 0);
    if (header.toString('ascii', 0, 5) !== 'HMBK1') throw new Error('Định dạng backup không hợp lệ');
    iv = header.subarray(5, 17);
    tag = Buffer.alloc(16); await file.read(tag, 0, 16, size - 16);
    const decipher = createDecipheriv('aes-256-gcm', key, iv); decipher.setAuthTag(tag);
    await pipeline(createReadStream(encrypted, { start: 17, end: size - 17 }), decipher,
      createWriteStream(archive, { mode: 0o600 }));
  } finally { await file.close(); }
  await writeFile(config, `uri: ${JSON.stringify(uri)}\n`, { mode: 0o600 });
  connection = await mongoose.createConnection(uri, { dbName: tempDb }).asPromise();
  await run('mongorestore', ['--config', config, '--gzip', '--archive=' + archive,
    '--nsFrom=' + database + '.*', '--nsTo=' + tempDb + '.*']);
  const requiredCollections = ['san_pham', 'don_hang', 'nguoi_dung', 'ma_giam_gia'];
  const names = (await connection.db.listCollections().toArray()).map((entry) => entry.name);
  const counts = {};
  for (const name of requiredCollections) {
    if (!names.includes(name)) throw new Error(`Backup thiếu collection ${name}`);
    counts[name] = await connection.db.collection(name).countDocuments();
  }
  process.stdout.write(`Restore verify thành công trên ${tempDb}: ${JSON.stringify(counts)}\n`);
} finally {
  if (connection) { await connection.dropDatabase(); await connection.close(); }
  await rm(dir, { recursive: true, force: true });
}
