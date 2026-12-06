import { Body, Controller, ForbiddenException, Get, Headers, Inject, Post, Query } from '@nestjs/common';
import type { ActivityActionType } from '@handmade/shared-types';
import { ActivityLogsService } from './activity-logs.service.js';
import { AuthService } from '../auth/auth.service.js';

@Controller('activity')
export class ActivityLogsController {
  constructor(
    @Inject(ActivityLogsService)
    private readonly activityLogsService: ActivityLogsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Post()
  async recordActivity(@Body() body: Record<string, unknown>, @Headers('authorization') authorization?: string) {
    const actor = authorization ? await this.auth.authenticate(authorization) : null;
    return this.activityLogsService.recordActivity(actor ? { ...body, actorId: actor.sub } : body);
  }

  @Get()
  async listActivity(
    @Query('actorId') actorId: string,
    @Query('dayBucket') dayBucket?: string,
    @Query('actionType') actionType?: ActivityActionType,
    @Query('limit') limit?: string,
    @Headers('authorization') authorization?: string,
  ) {
    const actor = await this.auth.authenticate(authorization);
    if (actor.role !== 'admin' && actor.sub !== actorId) throw new ForbiddenException('Không được xem hoạt động của tài khoản khác');
    return this.activityLogsService.listUserActivity({
      actorId,
      dayBucket,
      actionType,
      limit: limit ? Number(limit) : undefined,
    });
  }
}
