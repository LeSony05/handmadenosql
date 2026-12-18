import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { StudioProjectRecord, StudioProjectRecordSchema } from './studio-project.schema.js';
import { StudioProjectsController } from './studio-projects.controller.js';
import { StudioProjectsService } from './studio-projects.service.js';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: StudioProjectRecord.name, schema: StudioProjectRecordSchema }])],
  controllers: [StudioProjectsController],
  providers: [StudioProjectsService],
})
export class StudioProjectsModule {}
