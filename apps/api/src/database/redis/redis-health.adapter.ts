import { Injectable } from '@nestjs/common';
import { createClient } from 'redis';
import { loadEnvironment } from '../../config/environment.js';
import type { DatabaseHealthAdapter, DatabaseStatus } from '../database-health.types.js';

@Injectable()
export class RedisHealthAdapter implements DatabaseHealthAdapter {
  readonly name = 'redis' as const;

  async check(): Promise<DatabaseStatus> {
    const { redisUrl } = loadEnvironment();
    if (!redisUrl) {
      return 'not-configured';
    }
    const client = createClient({
      url: redisUrl,
      socket: { connectTimeout: 2000, reconnectStrategy: false },
    });
    try {
      await client.connect();
      const pong = await client.ping();
      return pong === 'PONG' ? 'up' : 'down';
    } catch {
      return 'down';
    } finally {
      await client.disconnect().catch(() => undefined);
    }
  }
}
