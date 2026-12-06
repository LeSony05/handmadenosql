import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from './app.module.js';
import { loadEnvironment } from './config/environment.js';
import { createHash, randomUUID } from 'node:crypto';
import { RedisKeyValueService } from './database/redis/redis-kv.service.js';
import { loginRateKey } from './modules/auth/rate-limit-key.js';
import { requestLogMiddleware } from './common/logging/request-context.js';
import { ApiErrorFilter } from './common/logging/error-filter.js';
import { initApiSentry } from './common/logging/sentry.js';

function loadRootEnvFile(): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(currentDir, '../../../.env'),
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && typeof process.loadEnvFile === 'function') {
      try {
        process.loadEnvFile(candidate);
      } catch {
        // Ignore if environment variables are already provided externally
      }
      break;
    }
  }
}

export function configureApiApp(app: INestApplication): INestApplication {
  const config = loadEnvironment();
  const limiter = app.get(RedisKeyValueService);
  initApiSentry();
  app.use(requestLogMiddleware);
  app.useGlobalFilters(new ApiErrorFilter());
  const rateNamespace = process.env.NODE_ENV === 'test' ? `test:${randomUUID()}` : 'live';
  (app as NestExpressApplication).useBodyParser('json', { limit: '256kb' });
  app.use((_request: unknown, response: { setHeader(name: string, value: string): void }, next: () => void) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (process.env.NODE_ENV === 'production') response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use((request: { ip?: string; path?: string; body?: Record<string, unknown> }, response: { status(code: number): { json(body: unknown): void }; setHeader(name: string, value: string): void }, next: () => void) => {
    void (async () => {
      const ip = request.ip ?? 'unknown';
      const path = request.path ?? '';
      const globalKey = `ratelimit:all:${rateNamespace}:${createHash('sha256').update(ip).digest('hex')}`;
      const globalRate = await limiter.incrementWindow(globalKey, 60);
      if (globalRate.count > 300) {
        response.setHeader('Retry-After', String(globalRate.retryAfter));
        response.status(429).json({ message: 'Quá nhiều yêu cầu, vui lòng thử lại sau' });
        return;
      }
      const routeLimits: Record<string, number> = { '/api/v1/auth/login': 5, '/api/v1/auth/register': 30, '/api/v1/auth/forgot-password': 5, '/api/v1/auth/resend-verification': 5, '/api/v1/support/tickets': 5 };
      const limit = routeLimits[path];
      if (limit && request.body && (path !== '/api/v1/auth/login' || typeof request.body.email === 'string')) {
        const identity = path === '/api/v1/auth/login' ? String(request.body.email).trim().toLowerCase() : '';
        const key = path === '/api/v1/auth/login' ? loginRateKey(ip, identity, rateNamespace) : `ratelimit:${rateNamespace}:${createHash('sha256').update(`${path}:${ip}:${identity}`).digest('hex')}`;
        const rate = await limiter.incrementWindow(key, 15 * 60);
        if (rate.count > limit) {
          response.setHeader('Retry-After', String(rate.retryAfter));
          response.status(429).json({ message: 'Thử quá nhiều lần, vui lòng thử lại sau' });
          return;
        }
      }
      next();
    })().catch(() => response.status(503).json({ message: 'Tạm thời không thể kiểm tra giới hạn yêu cầu' }));
  });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: config.corsAllowedOrigins,
    credentials: true,
  });
  return app;
}

export async function bootstrap() {
  loadRootEnvFile();
  const { port } = loadEnvironment();
  const app = await NestFactory.create(AppModule);
  configureApiApp(app);
  await app.listen(port, '0.0.0.0');
}

const normalizedArgv = process.argv[1]?.replace(/\\/g, '/');
const isEntrypoint =
  Boolean(normalizedArgv) &&
  (normalizedArgv!.endsWith('/main.ts') || normalizedArgv!.endsWith('/main.js'));

if (isEntrypoint) {
  void bootstrap();
}
