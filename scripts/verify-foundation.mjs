import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const apiPort = Number(process.env.VERIFY_API_PORT ?? 4110);
const baseUrl = process.env.VERIFY_API_URL ?? `http://127.0.0.1:${apiPort}/api/v1`;

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHealth(url, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${url}/health/live`);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await sleep(400);
  }
  return false;
}

async function runVerificationAgainst(url) {
  const liveRes = await fetch(`${url}/health/live`);
  assert.equal(liveRes.status, 200, 'GET /health/live must return 200');
  const liveBody = await liveRes.json();
  assert.equal(liveBody.status, 'ok');

  const readyRes = await fetch(`${url}/health/ready`);
  assert.equal(readyRes.status, 200, 'GET /health/ready must return 200 when MongoDB is up');
  const readyBody = await readyRes.json();
  assert.equal(readyBody.status, 'ready');
  assert.equal(readyBody.databases.mongodb, 'up');

  const categoriesRes = await fetch(`${url}/categories`);
  assert.equal(categoriesRes.status, 200, 'GET /categories must return 200');
  const categoriesBody = await categoriesRes.json();
  assert.ok(
    Array.isArray(categoriesBody.items) && categoriesBody.items.length >= 4,
    'Seeded categories must include at least 4 categories',
  );

  const listRes = await fetch(`${url}/products?limit=48`);
  assert.equal(listRes.status, 200, 'GET /products must return 200');
  const listBody = await listRes.json();
  assert.ok(
    listBody.total >= 12 && listBody.items.length >= 12,
    `Seeded product list must contain at least 12 products (received ${listBody.total})`,
  );

  const filterRes = await fetch(`${url}/products?category=len-soi&sort=price-asc`);
  assert.equal(filterRes.status, 200);
  const filterBody = await filterRes.json();
  assert.ok(filterBody.items.length > 0, 'Filtered category len-soi must return products');
  for (const item of filterBody.items) {
    assert.equal(item.categorySlug, 'len-soi', 'Filtered products must belong to len-soi');
    assert.ok(Number.isInteger(item.priceVnd), 'Product priceVnd must be an integer');
  }

  const invalidRes = await fetch(`${url}/products?sort=invalid-sort`);
  assert.equal(invalidRes.status, 400, 'Invalid sort query must return HTTP 400');

  const statsRes = await fetch(`${url}/products/stats`);
  assert.equal(statsRes.status, 200, 'GET /products/stats must return 200');
  const statsBody = await statsRes.json();
  assert.ok(statsBody.totalProducts >= 12, 'MongoDB stats aggregation must count >= 12 products');
  assert.ok(Array.isArray(statsBody.byCategory) && statsBody.byCategory.length >= 4);

  const detailRes = await fetch(`${url}/products/len-milk-cotton-125g`);
  assert.equal(detailRes.status, 200, 'GET /products/len-milk-cotton-125g must return 200');
  const detailBody = await detailRes.json();
  assert.equal(detailBody.slug, 'len-milk-cotton-125g');
  assert.ok(Number.isInteger(detailBody.priceVnd), 'Detail priceVnd must be an integer');
  assert.ok(Array.isArray(detailBody.variants) && detailBody.variants.length > 0);
  assert.ok(Array.isArray(detailBody.relatedProducts) && detailBody.relatedProducts.length === 4);

  const missingRes = await fetch(`${url}/products/khong-ton-tai-slug`);
  assert.equal(missingRes.status, 404, 'Missing product slug must return HTTP 404');

  // Stage 6: Auth & Redis cart with TTL + merge
  const guestSession = `verify-guest-${Date.now()}`;
  const cartAddRes = await fetch(`${url}/carts/guest/${guestSession}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productSlug: 'len-milk-cotton-125g', quantity: 2 }),
  });
  assert.equal(cartAddRes.status, 201, 'POST /carts/guest/:sessionId/items must return 201');
  const cartBody = await cartAddRes.json();
  assert.equal(cartBody.redisKey, `cart:guest:${guestSession}`);
  assert.ok(cartBody.ttlSeconds > 0, 'Redis cart must have positive TTL');
  const registerRes = await fetch(`${url}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Verify Script',
      email: `verify.${Date.now()}@example.invalid`,
      password: globalThis.crypto.randomUUID(),
    }),
  });
  assert.equal(registerRes.status, 201, 'Verification customer must be registered');
  const session = await registerRes.json();
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` };

  const facetRes = await fetch(`${url}/products/search?category=len-soi&limit=2`);
  assert.equal(facetRes.status, 200, 'MongoDB faceted search must respond');
  const facetBody = await facetRes.json();
  assert.ok(facetBody.total >= facetBody.items.length && facetBody.items.length <= 2);
  assert.ok(facetBody.facets.some(({ key }) => key === 'dyeLot'));

  // Stage 7: COD Order & Cancel with atomic stock restore
  const orderRes = await fetch(`${url}/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      guestSessionId: guestSession,
      shippingAddress: {
        recipientName: 'Verify Script',
        phone: '0901234567',
        street: '24 Trần Phú',
        district: 'Phường 3',
        city: 'Đà Lạt',
      },
      items: [{ productSlug: 'len-milk-cotton-125g', quantity: 1 }],
    }),
  });
  assert.equal(orderRes.status, 201, 'POST /orders must return 201');
  const orderBody = await orderRes.json();
  assert.equal(orderBody.status, 'PENDING');

  const cancelRes = await fetch(`${url}/orders/${orderBody.orderCode}/cancel`, {
    method: 'POST',
    headers,
  });
  assert.equal(cancelRes.status, 201, 'POST /orders/:code/cancel must return 201');
  const cancelBody = await cancelRes.json();
  assert.equal(cancelBody.status, 'CANCELLED');
  assert.equal(cancelBody.inventoryRestored, true);

  // Stage 8: Cassandra activity log
  const activityRes = await fetch(`${url}/activity?actorId=${session.user.id}`);
  assert.equal(activityRes.status, 200, 'GET /activity must return 200');
  const activityBody = await activityRes.json();
  assert.equal(activityBody.keyspace, 'handmade_activity');
  assert.equal(activityBody.table, 'hoat_dong_nguoi_dung_theo_ngay');

  // Stage 9: Neo4j recommendations
  const recRes = await fetch(`${url}/recommendations/len-milk-cotton-125g`);
  assert.equal(recRes.status, 200, 'GET /recommendations/:slug must return 200');
  const recBody = await recRes.json();
  assert.ok(Array.isArray(recBody.items) && recBody.items.length > 0);

  console.log('✔ Full NoSQL milestone verification passed:', {
    health: readyBody.databases,
    categories: categoriesBody.items.length,
    products: listBody.total,
    redisCartKey: cartBody.redisKey,
    orderVerified: orderBody.orderCode,
    cassandraKeyspace: activityBody.keyspace,
    recommendationEngine: recBody.sourceEngine,
  });
}

async function main() {
  if (process.env.VERIFY_REQUIRE_RUNNING === 'true') {
    await runVerificationAgainst(baseUrl);
    return;
  }

  const alreadyRunning = await waitForHealth(baseUrl, 1200);
  if (alreadyRunning) {
    await runVerificationAgainst(baseUrl);
    return;
  }

  const apiMain = resolve(root, 'apps/api/dist/main.js');
  const child = spawn(process.execPath, [apiMain], {
    cwd: resolve(root, 'apps/api'),
    env: {
      ...process.env,
      API_PORT: String(apiPort),
      REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
      CASSANDRA_CONTACT_POINTS: process.env.CASSANDRA_CONTACT_POINTS ?? '127.0.0.1:9042',
      CASSANDRA_LOCAL_DATACENTER: process.env.CASSANDRA_LOCAL_DATACENTER ?? 'datacenter1',
      NEO4J_URI: process.env.NEO4J_URI ?? 'bolt://127.0.0.1:7687',
      NEO4J_USERNAME: process.env.NEO4J_USERNAME ?? 'neo4j',
      NEO4J_PASSWORD: process.env.NEO4J_PASSWORD ?? 'handmade_dev_password',
    },
    stdio: 'inherit',
  });

  try {
    const ready = await waitForHealth(baseUrl, 15000);
    assert.ok(ready, `API failed to become healthy at ${baseUrl}`);
    await runVerificationAgainst(baseUrl);
  } finally {
    child.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error('✖ Foundation verification failed:', error.message);
  process.exit(1);
});
