import { Module } from '@nestjs/common';
import { RedisHealthAdapter } from './redis-health.adapter.js';
import { REDIS_KV_STORE, RedisKeyValueService } from './redis-kv.service.js';

@Module({
  providers: [
    RedisHealthAdapter,
    RedisKeyValueService,
    {
      provide: REDIS_KV_STORE,
      useExisting: RedisKeyValueService,
    },
  ],
  exports: [RedisHealthAdapter, RedisKeyValueService, REDIS_KV_STORE],
})
export class RedisModule {}
