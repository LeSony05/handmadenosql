import { Injectable } from '@nestjs/common';
import { Client } from 'cassandra-driver';
import { loadEnvironment } from '../../config/environment.js';
import type { DatabaseHealthAdapter, DatabaseStatus } from '../database-health.types.js';

@Injectable()
export class CassandraHealthAdapter implements DatabaseHealthAdapter {
  readonly name = 'cassandra' as const;

  async check(): Promise<DatabaseStatus> {
    const { cassandraContactPoints, cassandraLocalDatacenter } = loadEnvironment();
    if (!cassandraContactPoints?.length || !cassandraLocalDatacenter) {
      return 'not-configured';
    }
    const client = new Client({
      contactPoints: cassandraContactPoints,
      localDataCenter: cassandraLocalDatacenter,
      socketOptions: { connectTimeout: 2500, readTimeout: 2500 },
    });
    try {
      await client.connect();
      const result = await client.execute('SELECT release_version FROM system.local');
      return result.rows.length > 0 ? 'up' : 'down';
    } catch {
      return 'down';
    } finally {
      await client.shutdown().catch(() => undefined);
    }
  }
}
