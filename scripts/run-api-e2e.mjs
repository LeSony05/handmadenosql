import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

if (process.env.NODE_ENV === 'production') {
  throw new Error('E2E must not run with NODE_ENV=production');
}
process.env.ADMIN_EMAIL = 'admin@mayvalen.vn';
process.env.ADMIN_PASSWORD = 'handmade_admin_2026';

const sourceUri = process.env.MONGODB_URI;
if (!sourceUri) {
  throw new Error('Set MONGODB_URI in .env before running API e2e tests');
}

const testDatabase = process.env.MONGODB_TEST_DATABASE ?? 'handmade_test';
if (!/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(testDatabase)) {
  throw new Error('MONGODB_TEST_DATABASE must be a simple database name');
}

const uri = new URL(sourceUri);
const sourceDatabase = decodeURIComponent(uri.pathname.slice(1));
if (testDatabase === sourceDatabase) {
  throw new Error('E2E database must differ from the application database');
}
if (!testDatabase.endsWith('_test')) {
  throw new Error('E2E database name must end with _test');
}
uri.pathname = `/${testDatabase}`;
uri.searchParams.set('directConnection', 'true');
process.env.MONGODB_URI = uri.toString();

await mongoose.connect(process.env.MONGODB_URI);
await mongoose.connection.dropDatabase();
await mongoose.disconnect();

const runner = spawn(process.execPath, [
  '../../node_modules/vitest/vitest.mjs',
  'run', '--configLoader', 'runner', '--config', 'vitest.e2e.config.ts',
  ...process.argv.slice(2),
], { stdio: 'inherit', env: process.env });

runner.on('error', (error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
runner.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
