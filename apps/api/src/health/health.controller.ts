import { Controller, Get, HttpException, HttpStatus, Inject } from '@nestjs/common';
import { DatabaseHealthService } from '../database/database-health.service.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DatabaseHealthService)
    private readonly databaseHealthService: DatabaseHealthService,
  ) {}

  @Get('live')
  getLiveness() {
    return {
      status: 'ok',
      service: '@handmade/api',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async getReadiness() {
    const databases = await this.databaseHealthService.checkAll();
    const isReady = databases.mongodb === 'up';

    const payload = {
      status: isReady ? 'ready' : 'unavailable',
      databases,
      timestamp: new Date().toISOString(),
    };

    if (!isReady) {
      throw new HttpException(payload, HttpStatus.SERVICE_UNAVAILABLE);
    }

    return payload;
  }
}
