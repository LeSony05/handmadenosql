import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ImageStorage, UploadsService } from './uploads.service.js';
import { UploadsController } from './uploads.controller.js';

@Module({ imports: [AuthModule], providers: [ImageStorage, UploadsService], controllers: [UploadsController], exports: [UploadsService] })
export class UploadsModule {}
