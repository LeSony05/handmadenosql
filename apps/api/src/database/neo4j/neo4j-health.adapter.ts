import { Injectable } from '@nestjs/common';
import neo4j from 'neo4j-driver';
import { loadEnvironment } from '../../config/environment.js';
import type { DatabaseHealthAdapter, DatabaseStatus } from '../database-health.types.js';

@Injectable()
export class Neo4jHealthAdapter implements DatabaseHealthAdapter {
  readonly name = 'neo4j' as const;

  async check(): Promise<DatabaseStatus> {
    const { neo4jUri, neo4jUsername, neo4jPassword } = loadEnvironment();
    if (!neo4jUri || !neo4jUsername || !neo4jPassword) {
      return 'not-configured';
    }
    const driver = neo4j.driver(
      neo4jUri,
      neo4j.auth.basic(neo4jUsername, neo4jPassword),
      { connectionTimeout: 2500 },
    );
    try {
      const info = await driver.getServerInfo();
      return info ? 'up' : 'down';
    } catch {
      return 'down';
    } finally {
      await driver.close().catch(() => undefined);
    }
  }
}
