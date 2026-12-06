import { Body, Controller, Get, Inject, Post, Query } from '@nestjs/common';
import type { ActivityActionType } from '@handmade/shared-types';
import { ActivityLogsService } from './activity-logs.service.js';

@Controller('activity')
export class ActivityLogsController {
  constructor(
    @Inject(ActivityLogsService)
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  @Post()
  async recordActivity(@Body() body: unknown) {
    return this.activityLogsService.recordActivity(body);
  }

  @Get()
  async listActivity(
    @Query('actorId') actorId: string,
    @Query('dayBucket') dayBucket?: string,
    @Query('actionType') actionType?: ActivityActionType,
    @Query('limit') limit?: string,
  ) {
    return this.activityLogsService.listUserActivity({
      actorId,
      dayBucket,
      actionType,
      limit: limit ? Number(limit) : undefined,
    });
  }
}
