-- Cassandra CQL Schema, Seed & Query Script for Mây & Len Handmade NoSQL
-- Usage:
-- docker exec -i handmade-nosql-cassandra-1 cqlsh < database-scripts/cassandra/schema-and-queries.cql

CREATE KEYSPACE IF NOT EXISTS handmade_activity
WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1};

USE handmade_activity;

-- Partition key: (actor_id, day_bucket)
-- Clustering keys: occurred_at DESC, event_id ASC
CREATE TABLE IF NOT EXISTS hoat_dong_nguoi_dung_theo_ngay (
  actor_id text,
  day_bucket text,
  occurred_at timestamp,
  event_id text,
  action_type text,
  product_slug text,
  search_query text,
  metadata_json text,
  PRIMARY KEY ((actor_id, day_bucket), occurred_at, event_id)
) WITH CLUSTERING ORDER BY (occurred_at DESC, event_id ASC);

-- Sample Time-Series Activity Data
INSERT INTO hoat_dong_nguoi_dung_theo_ngay (actor_id, day_bucket, occurred_at, event_id, action_type, product_slug, search_query, metadata_json)
VALUES ('user-minh-anh', '2026-11-22', '2026-11-22T09:10:00Z', 'evt-001', 'SEARCH_CATALOG', null, 'len milk cotton', '{"source":"header-search"}');

INSERT INTO hoat_dong_nguoi_dung_theo_ngay (actor_id, day_bucket, occurred_at, event_id, action_type, product_slug, search_query, metadata_json)
VALUES ('user-minh-anh', '2026-11-22', '2026-11-22T09:12:30Z', 'evt-002', 'VIEW_PRODUCT', 'len-milk-cotton-125g', null, '{"category":"len-soi"}');

INSERT INTO hoat_dong_nguoi_dung_theo_ngay (actor_id, day_bucket, occurred_at, event_id, action_type, product_slug, search_query, metadata_json)
VALUES ('user-minh-anh', '2026-11-22', '2026-11-22T09:15:10Z', 'evt-003', 'ADD_TO_CART', 'len-milk-cotton-125g', null, '{"quantity":"2"}');

INSERT INTO hoat_dong_nguoi_dung_theo_ngay (actor_id, day_bucket, occurred_at, event_id, action_type, product_slug, search_query, metadata_json)
VALUES ('user-minh-anh', '2026-11-22', '2026-11-22T09:18:45Z', 'evt-004', 'PLACE_ORDER', 'len-milk-cotton-125g', null, '{"orderCode":"ML-1048","totalVnd":"237000"}');

-- Query 1: Retrieve time-ordered activity for a user on a date bucket
SELECT actor_id, day_bucket, occurred_at, action_type, product_slug, search_query
FROM hoat_dong_nguoi_dung_theo_ngay
WHERE actor_id = 'user-minh-anh' AND day_bucket = '2026-11-22'
LIMIT 10;

-- Query 2: Retrieve activity within a specific timestamp range
SELECT actor_id, occurred_at, action_type, product_slug
FROM hoat_dong_nguoi_dung_theo_ngay
WHERE actor_id = 'user-minh-anh'
  AND day_bucket = '2026-11-22'
  AND occurred_at >= '2026-11-22T09:12:00Z'
  AND occurred_at <= '2026-11-22T09:20:00Z';
