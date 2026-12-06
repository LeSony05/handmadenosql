import { createCipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, copyFile, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';

function required(name) { const value = process.env[name]; if (!value) throw new Error(`${name} chưa được cấu hình`); return value; }
function run(cmd, args) { return new Promise((resolve, reject) => {
  const processHandle = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let output = ''; processHandle.stderr.on('data', (chunk) => { output += chunk.toString().slice(0, 500); });
  processHandle.on('error', reject); processHandle.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${cmd} thất bại: ${output.slice(-500)}`)));
}); }
function storage() {
  const bucket = required('BACKUP_S3_BUCKET');
  if (bucket === process.env.S3_BUCKET) throw new Error('Bucket backup phải tách khỏi bucket ảnh');
  const client = new S3Client({ region: process.env.BACKUP_S3_REGION || 'auto', endpoint: process.env.BACKUP_S3_ENDPOINT || undefined,
    forcePathStyle: Boolean(process.env.BACKUP_S3_ENDPOINT), credentials: {
      accessKeyId: required('BACKUP_S3_ACCESS_KEY_ID'), secretAccessKey: required('BACKUP_S3_SECRET_ACCESS_KEY'),
    } });
  return { client, bucket };
}
async function rotate(client, bucket, prefix, keep) {
  const entries = [];
  let cursor;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: cursor }));
    entries.push(...(page.Contents ?? []).filter((item) => item.Key?.endsWith('.enc')));
    cursor = page.NextContinuationToken;
  } while (cursor);
  entries.sort((a, b) => (b.LastModified?.getTime() ?? 0) - (a.LastModified?.getTime() ?? 0));
  const stale = entries.slice(keep).map((item) => ({ Key: item.Key }));
  for (let offset = 0; offset < stale.length; offset += 1000)
    await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: stale.slice(offset, offset + 1000) } }));
}

const localOnly = process.argv.includes('--local-only');
const uri = required('MONGODB_URI');
const database = process.env.MONGODB_DATABASE || decodeURIComponent(new URL(uri).pathname.slice(1));
if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(database)) throw new Error('Tên database không hợp lệ');
const key = Buffer.from(required('BACKUP_ENCRYPTION_KEY'), 'base64');
if (key.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY phải là 32 byte base64');
const dir = await mkdtemp(join(tmpdir(), 'handmade-backup-'));
const archive = join(dir, 'dump.gz');
const encrypted = join(dir, 'dump.enc');
const config = join(dir, 'mongo.yml');
const destination = process.env.BACKUP_LOCAL_PATH;
try {
  await writeFile(config, `uri: ${JSON.stringify(uri)}\n`, { mode: 0o600 });
  await run('mongodump', ['--config', config, '--db', database, '--archive=' + archive, '--gzip']);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  await writeFile(encrypted, Buffer.concat([Buffer.from('HMBK1'), iv]), { mode: 0o600, flag: 'wx' });
  await pipeline(createReadStream(archive), cipher, createWriteStream(encrypted, { flags: 'a' }));
  await appendFile(encrypted, cipher.getAuthTag());
  if (localOnly) {
    if (!destination) throw new Error('BACKUP_LOCAL_PATH cần đặt khi chạy --local-only');
    await copyFile(encrypted, destination, constants.COPYFILE_EXCL);
    process.stdout.write(`Backup mã hóa cục bộ: ${destination}\n`);
  } else {
    const { client, bucket } = storage();
    const date = new Date().toISOString().slice(0, 10);
    const size = (await stat(encrypted)).size;
    const dailyKey = `daily/${date}-${Date.now()}.enc`;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: dailyKey, Body: createReadStream(encrypted), ContentLength: size }));
    if (new Date().getUTCDay() === 0) await client.send(new PutObjectCommand({ Bucket: bucket,
      Key: `weekly/${date}-${Date.now()}.enc`, Body: createReadStream(encrypted), ContentLength: size }));
    await rotate(client, bucket, 'daily/', 7);
    await rotate(client, bucket, 'weekly/', 4);
    process.stdout.write(`Đã lưu backup mã hóa: ${dailyKey}\n`);
    client.destroy();
  }
} finally { await rm(dir, { recursive: true, force: true }); }
