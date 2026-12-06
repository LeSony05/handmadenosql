#!/usr/bin/env bash
# Redis Key-Value & TTL Demonstration Script for Mây & Len Handmade NoSQL
# Demonstrates at least 2 key groups with explicit TTL expiration:
#   1) cart:guest:{sessionId}
#   2) cart:user:{userId}
#   3) cache:product:{slug}

set -euo pipefail

CONTAINER="${REDIS_CONTAINER:-handmade-nosql-redis-1}"

echo "=== 1. Setting guest cart key with 259200s (3 days) TTL ==="
docker exec -i "$CONTAINER" redis-cli SET "cart:guest:demo-sess-01" \
  '[{"productSlug":"len-milk-cotton-125g","variantSku":"LEN-001-CORAL-125","unitPriceVnd":68000,"quantity":2,"lineTotalVnd":136000}]' \
  EX 259200

echo "=== 2. Setting user cart key with 1209600s (14 days) TTL ==="
docker exec -i "$CONTAINER" redis-cli SET "cart:user:user-minh-anh" \
  '[{"productSlug":"bo-kit-moc-tulip","variantSku":"KIT-014-ROSE","unitPriceVnd":159000,"quantity":1,"lineTotalVnd":159000}]' \
  EX 1209600

echo "=== 3. Setting hot product cache key with 1800s (30 minutes) TTL ==="
docker exec -i "$CONTAINER" redis-cli SET "cache:product:len-milk-cotton-125g" \
  '{"slug":"len-milk-cotton-125g","name":"Len Milk Cotton 125g","priceVnd":68000}' \
  EX 1800

echo "=== 4. Verifying keys and TTLs in Redis ==="
for KEY in "cart:guest:demo-sess-01" "cart:user:user-minh-anh" "cache:product:len-milk-cotton-125g"; do
  echo "Key: $KEY"
  docker exec -i "$CONTAINER" redis-cli TTL "$KEY"
  docker exec -i "$CONTAINER" redis-cli GET "$KEY"
done
