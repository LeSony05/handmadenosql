#!/usr/bin/env bash

set -euo pipefail

MONGO_CONTAINER="${MONGO_CONTAINER:-handmade-nosql-mongodb-1}"
CASSANDRA_CONTAINER="${CASSANDRA_CONTAINER:-handmade-nosql-cassandra-1}"

docker exec "$MONGO_CONTAINER" mongosh --quiet \
  --username handmade_admin \
  --password handmade_dev_password \
  --authenticationDatabase admin \
  handmade \
  --eval '
    const mappings = {
      categories: "danh_muc",
      products: "san_pham",
      users: "nguoi_dung",
      orders: "don_hang",
      reviews: "danh_gia",
    };
    const existing = new Set(db.getCollectionNames());
    for (const [source, target] of Object.entries(mappings)) {
      if (existing.has(source) && existing.has(target)) {
        throw new Error(`Khong the doi ${source}: collection dich ${target} da ton tai`);
      }
      if (existing.has(source)) {
        db.getCollection(source).renameCollection(target);
        print(`${source} -> ${target}`);
      } else if (existing.has(target)) {
        print(`${target} da dung ten tieng Viet`);
      } else {
        print(`${source}: khong co du lieu de migrate`);
      }
    }
  '

docker exec "$CASSANDRA_CONTAINER" cqlsh -e "CREATE TABLE IF NOT EXISTS handmade_activity.hoat_dong_nguoi_dung_theo_ngay (actor_id text, day_bucket text, occurred_at timestamp, event_id text, action_type text, product_slug text, search_query text, metadata_json text, PRIMARY KEY ((actor_id, day_bucket), occurred_at, event_id)) WITH CLUSTERING ORDER BY (occurred_at DESC, event_id ASC);"

if docker exec "$CASSANDRA_CONTAINER" cqlsh -e \
  "DESCRIBE TABLE handmade_activity.user_activity_by_day" >/dev/null 2>&1; then
  docker exec "$CASSANDRA_CONTAINER" cqlsh -e \
    "COPY handmade_activity.user_activity_by_day TO '/tmp/handmade_activity.csv' WITH HEADER = TRUE;"
  docker exec "$CASSANDRA_CONTAINER" cqlsh -e \
    "COPY handmade_activity.hoat_dong_nguoi_dung_theo_ngay FROM '/tmp/handmade_activity.csv' WITH HEADER = TRUE;"
  echo "user_activity_by_day -> hoat_dong_nguoi_dung_theo_ngay"
  if [[ "${DROP_OLD_CASSANDRA_TABLE:-false}" == "true" ]]; then
    docker exec "$CASSANDRA_CONTAINER" cqlsh -e \
      "DROP TABLE handmade_activity.user_activity_by_day;"
    echo "Da xoa bang cu sau khi copy thanh cong"
  else
    echo "Bang cu duoc giu lai de rollback; dat DROP_OLD_CASSANDRA_TABLE=true de xoa"
  fi
else
  echo "Khong co bang Cassandra cu; bang tieng Viet da san sang"
fi

