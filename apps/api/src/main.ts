import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from './app.module.js';
import { loadEnvironment } from './config/environment.js';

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
  (app as NestExpressApplication).useBodyParser('json', { limit: '1100kb' });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: true,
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
