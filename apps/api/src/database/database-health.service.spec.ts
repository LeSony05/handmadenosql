import { describe, expect, it } from 'vitest';
import { DatabaseHealthService } from './database-health.service.js';
import type { DatabaseHealthAdapter } from './database-health.types.js';

function createStubAdapter(
  name: DatabaseHealthAdapter['name'],
  status: 'up' | 'down' | 'not-configured' | 'throws',
): DatabaseHealthAdapter {
  return {
    name,
    async check() {
      if (status === 'throws') {
        throw new Error(`${name} unreachable`);
      }
      return status;
    },
  };
}

describe('DatabaseHealthService', () => {
  it('reports all databases as up when every adapter succeeds', async () => {
    const service = new DatabaseHealthService([
      createStubAdapter('mongodb', 'up'),
      createStubAdapter('redis', 'up'),
      createStubAdapter('cassandra', 'up'),
      createStubAdapter('neo4j', 'up'),
    ]);

    const result = await service.checkAll();

    expect(result).toEqual({
      mongodb: 'up',
      redis: 'up',
      cassandra: 'up',
      neo4j: 'up',
    });
  });

  it('catches adapter exceptions and reports them as down without crashing other checks', async () => {
    const service = new DatabaseHealthService([
      createStubAdapter('mongodb', 'up'),
      createStubAdapter('redis', 'throws'),
      createStubAdapter('cassandra', 'up'),
      createStubAdapter('neo4j', 'down'),
    ]);

    const result = await service.checkAll();

    expect(result).toEqual({
      mongodb: 'up',
      redis: 'down',
      cassandra: 'up',
      neo4j: 'down',
    });
  });

  it('preserves not-configured status when optional adapters lack credentials or URLs', async () => {
    const service = new DatabaseHealthService([
      createStubAdapter('mongodb', 'up'),
      createStubAdapter('redis', 'not-configured'),
      createStubAdapter('cassandra', 'not-configured'),
      createStubAdapter('neo4j', 'not-configured'),
    ]);

    const result = await service.checkAll();

    expect(result).toEqual({
      mongodb: 'up',
      redis: 'not-configured',
      cassandra: 'not-configured',
      neo4j: 'not-configured',
    });
  });
});
