import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { DATABASE_HEALTH_ADAPTERS, type DatabaseHealthAdapter } from '../src/database/database-health.types.js';
import { configureApiApp } from '../src/main.js';

function stubAdapter(
  name: DatabaseHealthAdapter['name'],
  status: 'up' | 'down' | 'not-configured',
): DatabaseHealthAdapter {
  return {
    name,
    async check() {
      return status;
    },
  };
}

describe('HealthController (e2e)', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('GET /api/v1/health/live reports process liveness even when MongoDB is down', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DATABASE_HEALTH_ADAPTERS)
      .useValue([
        stubAdapter('mongodb', 'down'),
        stubAdapter('redis', 'down'),
        stubAdapter('cassandra', 'down'),
        stubAdapter('neo4j', 'down'),
      ])
      .compile();

    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();

    const response = await request(app.getHttpServer()).get('/api/v1/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      service: '@handmade/api',
    });
  });

  it('GET /api/v1/health/ready returns 200 when MongoDB is up even if secondary databases are down or not-configured', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DATABASE_HEALTH_ADAPTERS)
      .useValue([
        stubAdapter('mongodb', 'up'),
        stubAdapter('redis', 'up'),
        stubAdapter('cassandra', 'down'),
        stubAdapter('neo4j', 'not-configured'),
      ])
      .compile();

    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();

    const response = await request(app.getHttpServer()).get('/api/v1/health/ready');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ready',
      databases: {
        mongodb: 'up',
        redis: 'up',
        cassandra: 'down',
        neo4j: 'not-configured',
      },
    });
  });

  it('GET /api/v1/health/ready returns 503 when MongoDB is down', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DATABASE_HEALTH_ADAPTERS)
      .useValue([
        stubAdapter('mongodb', 'down'),
        stubAdapter('redis', 'up'),
        stubAdapter('cassandra', 'up'),
        stubAdapter('neo4j', 'up'),
      ])
      .compile();

    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();

    const response = await request(app.getHttpServer()).get('/api/v1/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      status: 'unavailable',
      databases: {
        mongodb: 'down',
        redis: 'up',
        cassandra: 'up',
        neo4j: 'up',
      },
    });
  });

  it('requires Redis for core readiness even when secondary databases are optional', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DATABASE_HEALTH_ADAPTERS).useValue([
        stubAdapter('mongodb', 'up'), stubAdapter('redis', 'down'),
        stubAdapter('cassandra', 'up'), stubAdapter('neo4j', 'up'),
      ]).compile();
    app = configureApiApp(moduleRef.createNestApplication()); await app.init();
    expect((await request(app.getHttpServer()).get('/api/v1/health/ready')).status).toBe(503);
  });
});
