import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function readJson(path) {
  assert.ok(existsSync(path), `${relative(root, path)} must exist`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

function findNestedLockfiles(directory, depth = 0) {
  if (depth > 4 || !existsSync(directory)) return [];

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name === '.git') return [];
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return findNestedLockfiles(path, depth + 1);
    return entry.name === 'package-lock.json' && directory !== root ? [relative(root, path)] : [];
  });
}

test('root workspace exposes the commands every application uses', () => {
  const rootPackage = readJson(join(root, 'package.json'));

  assert.deepEqual(rootPackage.workspaces, ['apps/*', 'packages/*']);
  for (const command of ['dev', 'build', 'typecheck', 'test']) {
    assert.equal(typeof rootPackage.scripts?.[command], 'string', `missing npm script: ${command}`);
  }
});

test('workspace package names are unique and stable', () => {
  const packagePaths = [
    'apps/web/package.json',
    'apps/admin/package.json',
    'apps/api/package.json',
    'packages/shared-types/package.json',
  ];
  const names = packagePaths.map((path) => readJson(join(root, path)).name);

  assert.deepEqual(names, [
    '@handmade/web',
    '@handmade/admin',
    '@handmade/api',
    '@handmade/shared-types',
  ]);
  assert.equal(new Set(names).size, names.length);
});

test('the repository owns exactly one npm lockfile', () => {
  assert.ok(existsSync(join(root, 'package-lock.json')), 'root package-lock.json must exist');
  assert.deepEqual(findNestedLockfiles(root), []);
});

test('Docker Compose defines persistent healthy database services', () => {
  const standalone = process.env.DOCKER_COMPOSE_BIN;
  const args = ['-f', 'compose.yaml', 'config', '--format', 'json'];
  const result = spawnSync(standalone || 'docker', standalone ? args : ['compose', ...args], {
    cwd: root,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr || result.stdout || 'docker compose config failed');
  const config = JSON.parse(result.stdout);
  const serviceNames = ['mongodb', 'redis', 'cassandra', 'neo4j'];

  assert.deepEqual(Object.keys(config.services).sort(), serviceNames.sort());
  for (const name of serviceNames) {
    const service = config.services[name];
    assert.ok(service.healthcheck?.test, `${name} must define a healthcheck`);
    assert.ok(service.volumes?.length > 0, `${name} must mount a named volume`);
    for (const port of service.ports ?? []) {
      assert.equal(port.host_ip, '127.0.0.1', `${name} ports must bind to loopback`);
    }
  }
});
