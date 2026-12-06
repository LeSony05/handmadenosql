import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { RedisKeyValueService } from '../../database/redis/redis-kv.service.js';
import { OrdersService } from './orders.service.js';

@Injectable()
export class VnpayExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private readonly logger = new Logger(VnpayExpiryWorker.name);

  constructor(
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(RedisKeyValueService) private readonly redis: RedisKeyValueService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.runOnce().catch((error) => this.logger.error((error as Error).message)); }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async runOnce() {
    const lock = await this.redis.acquireLock('lock:vnpay-expiry', 120);
    if (!lock) return { scanned: 0, expired: 0 };
    try { return await this.orders.expireUnpaidVnpay(); }
    finally { await this.redis.releaseLock('lock:vnpay-expiry', lock); }
  }
}
