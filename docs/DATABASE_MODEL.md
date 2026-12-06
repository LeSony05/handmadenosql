# Thiết kế Mô hình Cơ sở Dữ liệu Đa Mô hình (NoSQL Database Model)

## 1. MongoDB (Document Database — 5 Collections)
- `danh_muc`: `{ slug, name, description, accentToken, productCount }` — Index: `{ slug: 1 }` (unique).
- `san_pham`: `{ code, slug, name, categorySlug, priceVnd, stock, status, variants[], specifications[], careInstructions[] }` — Indexes: `{ slug: 1 }`, `{ code: 1 }`, text index `{ name, shortDescription, code }`, `{ categorySlug: 1, status: 1, priceVnd: 1 }`.
- `nguoi_dung`: `{ fullName, email, passwordHash, phone, role, status }` — Index: `{ email: 1 }` (unique).
- `don_hang`: `{ orderCode, userId, status, paymentMethod: 'COD', shippingAddress, items[], subtotalVnd, shippingFeeVnd, totalVnd, inventoryRestored }` — Indexes: `{ orderCode: 1 }` (unique), `{ userId: 1, createdAt: -1 }`.
- `danh_gia`: `{ productSlug, productName, orderCode, authorName, rating, comment, verifiedPurchase, reply }` — Index: `{ productSlug: 1, createdAt: -1 }`.

## 2. Redis (Key-Value Store — 3 Nhóm Key có TTL)
- `cart:guest:{sessionId}`: JSON Array `CartItemSnapshot[]`, TTL `259200s` (3 ngày).
- `cart:user:{userId}`: JSON Array `CartItemSnapshot[]`, TTL `1209600s` (14 ngày).
- `cache:product:{slug}`: JSON Object `ProductDetail`, TTL `1800s` (30 phút).

## 3. Apache Cassandra (Column-Family Store)
- Keyspace: `handmade_activity`
- Bảng: `hoat_dong_nguoi_dung_theo_ngay`
- Partition Key: `(actor_id, day_bucket)`
- Clustering Keys: `occurred_at DESC, event_id ASC`

## 4. Neo4j (Graph Database)
- Node Labels (3): `User`, `Product`, `Category`
- Relationship Types (4): `BELONGS_TO`, `VIEWED`, `PURCHASED`, `SIMILAR_TO`
