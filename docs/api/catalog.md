# Catalog & Health REST API Contract

Tài liệu đặc tả các REST endpoint của lát cắt dọc (vertical slice) Foundation & Product Catalog trong dự án **Mây & Len — Handmade NoSQL**.

## Base URL

```text
http://127.0.0.1:4000/api/v1
```

---

## 1. Health & Readiness Endpoints

### `GET /api/v1/health/live`

Kiểm tra tiến trình NestJS API đang hoạt động (process liveness). Endpoint này không phụ thuộc vào kết nối cơ sở dữ liệu.

- **Response `200 OK`:**

```json
{
  "status": "ok",
  "service": "@handmade/api",
  "timestamp": "2026-11-22T10:00:00.000Z"
}
```

### `GET /api/v1/health/ready`

Kiểm tra trạng thái sẵn sàng của hệ thống và kết nối đến 4 cơ sở dữ liệu NoSQL (`mongodb`, `redis`, `cassandra`, `neo4j`).

- Mỗi database trả về một trong ba giá trị: `'up' | 'down' | 'not-configured'`.
- Nếu `mongodb` là `'up'`, endpoint trả về `200 OK` ngay cả khi các cơ sở dữ liệu phụ trợ (`redis`, `cassandra`, `neo4j`) đang `'down'` hoặc `'not-configured'`.
- Nếu `mongodb` là `'down'`, endpoint trả về `503 Service Unavailable`.

- **Response `200 OK`:**

```json
{
  "status": "ready",
  "databases": {
    "mongodb": "up",
    "redis": "up",
    "cassandra": "up",
    "neo4j": "up"
  },
  "timestamp": "2026-11-22T10:00:00.000Z"
}
```

---

## 2. Categories Endpoints

### `GET /api/v1/categories`

Trả về danh sách các danh mục sản phẩm hiện có từ collection `danh_muc` trong MongoDB.

- **Response `200 OK`:**

```json
{
  "items": [
    {
      "id": "6740...",
      "slug": "len-soi",
      "name": "Len sợi",
      "description": "40+ bảng màu mềm mại, ít xù cho thú bông, khăn và áo len.",
      "accentToken": "rose",
      "productCount": 4
    }
  ]
}
```

---

## 3. Products Catalog & CRUD Endpoints

Mọi giá trị tiền tệ (`priceVnd`, `compareAtPriceVnd`) bắt buộc là **số nguyên VND không âm** (`integer >= 0`).

### `GET /api/v1/products`

Truy vấn danh sách sản phẩm có lọc, tìm kiếm, sắp xếp và phân trang.

- **Query Parameters:**
  - `category` (optional): slug danh mục (`len-soi`, `bo-kit-diy`, `handmade`, `dung-cu`).
  - `search` (optional): từ khóa tìm kiếm không phân biệt hoa thường theo tên, mã sản phẩm hoặc mô tả ngắn.
  - `sort` (optional): `'popular' | 'newest' | 'price-asc' | 'price-desc'` (mặc định `'popular'`).
  - `page` (optional): số nguyên `>= 1` (mặc định `1`).
  - `limit` (optional): số nguyên từ `1` đến `48` (mặc định `12`).
  - `featured` (optional): `'true' | 'false'`.

- **Response `200 OK`:** `PaginatedProducts`
- **Response `400 Bad Request`:** Khi `sort`, `page`, hoặc `limit` nằm ngoài miền hợp lệ.

### `GET /api/v1/products/stats`

Thống kê tổng hợp danh mục và tồn kho bằng MongoDB Aggregation Pipeline (`$match`, `$group`, `$sum`, `$avg`, `$min`, `$max`, `$sort`) trên collection `san_pham`.

- **Response `200 OK`:** `CatalogStats` gồm `totalProducts`, `totalStock`, `averagePriceVnd`, `totalInventoryValueVnd` và mảng `byCategory`.

### `GET /api/v1/products/:slug`

Lấy thông tin chi tiết một sản phẩm theo `slug`, bao gồm danh sách biến thể (`variants`), thông số kỹ thuật (`specifications`), hướng dẫn bảo quản (`careInstructions`) và 4 sản phẩm liên quan (`relatedProducts`).

- **Response `200 OK`:** `ProductDetail`
- **Response `404 Not Found`:** Khi không tồn tại sản phẩm tương ứng với `slug`.

### `POST /api/v1/products`

Tạo mới một sản phẩm trong MongoDB (dành cho trang quản trị).

- **Request Body:** `CreateProductInput` (được kiểm tra bằng Zod schema `CreateProductInputSchema`).
- **Response `201 Created`:** `ProductDetail`
- **Response `400 Bad Request`:** Khi giá không phải số nguyên VND, tồn kho âm, hoặc thiếu trường bắt buộc.
- **Response `409 Conflict`:** Khi `code` hoặc `slug` đã tồn tại.

### `PATCH /api/v1/products/:id`

Cập nhật thông tin, giá VND hoặc tồn kho của sản phẩm theo `_id`, `slug`, hoặc `code`.

- **Request Body:** `UpdateProductInput`
- **Response `200 OK`:** `ProductDetail`
- **Response `400 Bad Request` / `404 Not Found`**

### `DELETE /api/v1/products/:id`

Xóa sản phẩm theo `_id`, `slug`, hoặc `code`.

- **Response `200 OK`:**

```json
{
  "deleted": true,
  "id": "6740..."
}
```
