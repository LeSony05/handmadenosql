import { Inject, Injectable } from '@nestjs/common';
import {
  DATABASE_HEALTH_ADAPTERS,
  type DatabaseHealthAdapter,
  type DatabaseHealthReport,
  type DatabaseName,
  type DatabaseStatus,
} from './database-health.types.js';

@Injectable()
export class DatabaseHealthService {
  constructor(
    @Inject(DATABASE_HEALTH_ADAPTERS)
    private readonly adapters: DatabaseHealthAdapter[],
  ) {}

  async checkAll(): Promise<DatabaseHealthReport> {
    const entries = await Promise.all(
      this.adapters.map(async (adapter): Promise<[DatabaseName, DatabaseStatus]> => {
        try {
          const status = await adapter.check();
          return [adapter.name, status];
        } catch {
          return [adapter.name, 'down'];
        }
      }),
    );

    const report: DatabaseHealthReport = {
      mongodb: 'not-configured',
      redis: 'not-configured',
      cassandra: 'not-configured',
      neo4j: 'not-configured',
    };

    for (const [name, status] of entries) {
      report[name] = status;
    }

    return report;
  }
}
