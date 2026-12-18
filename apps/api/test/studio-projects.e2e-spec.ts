import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';

describe('Studio projects (e2e)', () => {
  let app: INestApplication;
  let admin: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    expect(login.status).toBe(201);
    admin = `Bearer ${login.body.accessToken as string}`;
  });

  afterAll(async () => { await app?.close(); });

  it('lets admin manage templates while the storefront only sees active ones', async () => {
    const base = '/api/v1/studio-projects';
    const initial = await request(app.getHttpServer()).get(base);
    expect(initial.status).toBe(200);
    expect(initial.body.items).toHaveLength(4);

    const project = {
      id: 'test-hat', name: 'Mũ len', tagline: 'Mẫu thử',
      baseSkeins: { S: 1, M: 2, L: 3 },
      estimatedHours: { S: '2 giờ', M: '3 giờ', L: '4 giờ' },
      recommendedHookMm: 'Kim móc 4mm', active: false,
    };
    expect((await request(app.getHttpServer()).post(base).send(project)).status).toBe(401);
    const created = await request(app.getHttpServer()).post(base).set('Authorization', admin).send(project);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ id: 'test-hat', active: false, yarnWeightGrams: 125 });
    expect((await request(app.getHttpServer()).get(base)).body.items).toHaveLength(4);
    expect((await request(app.getHttpServer()).get(`${base}/admin`).set('Authorization', admin)).body.items).toHaveLength(5);

    const opened = await request(app.getHttpServer()).patch(`${base}/test-hat`)
      .set('Authorization', admin).send({ active: true });
    expect(opened.status).toBe(200);
    expect(opened.body).toMatchObject({ active: true, baseSkeins: { S: 1, M: 2, L: 3 } });
    expect((await request(app.getHttpServer()).get(base)).body.items).toHaveLength(5);
  });
});
