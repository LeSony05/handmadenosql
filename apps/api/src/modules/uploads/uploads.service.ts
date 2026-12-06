import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import type { UploadedImage } from '@handmade/shared-types';
import { loadEnvironment } from '../../config/environment.js';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 4096;
type ImageType = { mimeType: UploadedImage['mimeType']; format: 'jpeg' | 'png' | 'webp'; extension: string };

function detectImage(bytes: Buffer): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return { mimeType: 'image/jpeg', format: 'jpeg', extension: 'jpg' };
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return { mimeType: 'image/png', format: 'png', extension: 'png' };
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return { mimeType: 'image/webp', format: 'webp', extension: 'webp' };
  return null;
}

export interface StoragePort { put(key: string, body: Buffer, mimeType: string): Promise<string> }

@Injectable()
export class ImageStorage implements StoragePort {
  async put(key: string, body: Buffer, mimeType: string): Promise<string> {
    const config = loadEnvironment();
    if (!/^[a-z]+\/[0-9a-f-]+\.(jpg|png|webp)$/.test(key)) throw new BadRequestException('Đường dẫn ảnh không hợp lệ');
    if (process.env.NODE_ENV === 'production' && config.storageDriver !== 's3')
      throw new Error('Production cần Object Storage');
    if (config.storageDriver === 's3') {
      if (!config.s3Bucket || !config.s3AccessKeyId || !config.s3SecretAccessKey || !config.storagePublicUrl.startsWith('https://'))
        throw new Error('Cấu hình S3/CDN chưa đầy đủ');
      const client = new S3Client({ region: config.s3Region, endpoint: config.s3Endpoint,
        forcePathStyle: Boolean(config.s3Endpoint), credentials: { accessKeyId: config.s3AccessKeyId, secretAccessKey: config.s3SecretAccessKey } });
      await client.send(new PutObjectCommand({ Bucket: config.s3Bucket, Key: key, Body: body, ContentType: mimeType }));
    } else {
      const root = resolve(config.storageLocalDir);
      const destination = resolve(root, key);
      if (!destination.startsWith(root + '/')) throw new BadRequestException('Đường dẫn ảnh không hợp lệ');
      await mkdir(resolve(root, key.split('/')[0]!), { recursive: true });
      await writeFile(destination, body, { flag: 'wx' });
    }
    return `${config.storagePublicUrl.replace(/\/$/, '')}/${key}`;
  }

  async getLocal(purpose: string, filename: string): Promise<{ body: Buffer; mimeType: string }> {
    const config = loadEnvironment();
    if (config.storageDriver !== 'local' || !/^[a-z]+$/.test(purpose) || !/^[0-9a-f-]+\.(jpg|png|webp)$/.test(filename))
      throw new NotFoundException();
    const root = resolve(config.storageLocalDir);
    const path = resolve(root, join(purpose, filename));
    if (!path.startsWith(root + '/')) throw new NotFoundException();
    const mimeType = filename.endsWith('.jpg') ? 'image/jpeg' : filename.endsWith('.png') ? 'image/png' : 'image/webp';
    try { return { body: await readFile(path), mimeType }; } catch { throw new NotFoundException(); }
  }
}

@Injectable()
export class UploadsService {
  constructor(@Inject(ImageStorage) private readonly storage: ImageStorage) {}

  async upload(bytes: Buffer, purpose: string): Promise<UploadedImage> {
    if (!bytes?.length || bytes.length > MAX_BYTES) throw new BadRequestException('Ảnh phải có dung lượng tối đa 5 MB');
    const type = detectImage(bytes);
    if (!type) throw new BadRequestException('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP hợp lệ');
    let processed: Buffer;
    let width: number;
    let height: number;
    try {
      const pipeline = sharp(bytes, { limitInputPixels: MAX_DIMENSION * MAX_DIMENSION, failOn: 'error' });
      const metadata = await pipeline.metadata();
      if (metadata.format !== type.format || !metadata.width || !metadata.height || metadata.width > MAX_DIMENSION || metadata.height > MAX_DIMENSION)
        throw new BadRequestException('Định dạng hoặc kích thước ảnh không hợp lệ');
      processed = await pipeline.rotate().toFormat(type.format).toBuffer();
      width = metadata.width; height = metadata.height;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Ảnh hỏng hoặc vượt giới hạn kích thước');
    }
    const url = await this.storage.put(`${purpose}/${randomUUID()}.${type.extension}`, processed, type.mimeType);
    return { url, width, height, mimeType: type.mimeType };
  }
}
