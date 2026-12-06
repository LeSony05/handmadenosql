import { BadRequestException, Controller, Get, Headers, Inject, Param, Post, Res, StreamableFile, UploadedFile, UseInterceptors, Body } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UploadPurposeSchema } from '@handmade/shared-types';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { ImageStorage, UploadsService } from './uploads.service.js';

@Controller('uploads')
export class UploadsController {
  constructor(@Inject(UploadsService) private readonly uploads: UploadsService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Post('images')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2 } }))
  async upload(@UploadedFile() file: { buffer: Buffer } | undefined, @Body('purpose') rawPurpose: string,
    @Headers('authorization') authorization?: string) {
    const purpose = UploadPurposeSchema.safeParse(rawPurpose);
    if (!purpose.success) throw new BadRequestException('Mục đích tải ảnh không hợp lệ');
    await this.auth.authenticate(authorization, ...(purpose.data === 'product' || purpose.data === 'variant' || purpose.data === 'progress' ? ['admin'] as const : ['admin', 'customer'] as const));
    if (!file?.buffer) throw new BadRequestException('Thiếu ảnh');
    return this.uploads.upload(file.buffer, purpose.data);
  }

  @Get('local/:purpose/:filename')
  async local(@Param('purpose') purpose: string, @Param('filename') filename: string, @Res({ passthrough: true }) response: Response) {
    const file = await this.storage.getLocal(purpose, filename);
    response.setHeader('Content-Type', file.mimeType);
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return new StreamableFile(file.body);
  }
}
