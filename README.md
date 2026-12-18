# Mây & Len — Hệ thống Bán Len & Đồ Handmade Ứng dụng Đa CSDL NoSQL

Hệ thống thương mại điện tử chuyên về len sợi, dụng cụ đan móc, bộ kit DIY và sản phẩm thủ công Đà Lạt, xây dựng hoàn toàn trên kiến trúc **Polyglot Persistence (4 hệ quản trị CSDL NoSQL — không dùng RDBMS làm CSDL chính)**.

- **Học phần:** Cơ sở dữ liệu NoSQL — Khoa Công nghệ Thông tin, Trường Đại học Công Thương TP. Hồ Chí Minh (HUIT)
- **Nhóm thực hiện:** Nhóm 26 — Đặng Thái Hòa (`2001230254`, Nhóm trưởng), Lê Sony (`2001230759`), Mai Thị Hạnh Quyên (`2001230744`)
- **Giảng viên hướng dẫn:** Ngô Minh Anh Thư

---

## 1. Tính năng nổi bật & Đột phá NoSQL

[Kế hoạch hoàn thiện và ma trận nghiệm thu 8 ca sử dụng](docs/KE_HOACH_HOAN_THIEN_NHOM_26.md) ghi lại cách đối chiếu đặc tả, chạy demo, kiểm thử và bật VNPAY Sandbox.

- **🎨 Xưởng Phối Len & Tính Cuộn Tự Động (`/studio`):** Chọn dự án thủ công (*Khăn choàng, Túi hoa cúc, Áo Cardigan, Thú bông Amigurumi*), phối bảng 1–4 màu len với bản xem trước trực quan, tự tính số cuộn đồng bộ mã lô nhuộm (*Dye Lot*) và bấm **thêm trọn bộ vào giỏ Redis bằng 1 click** (đồng thời ghi nhận nhật ký Cassandra & tăng điểm Leaderboard).
- **⚡ Flash Sale Nguyên tử & Bảng Xếp Hạng Hot (`Redis DECR` + `Redis ZSET`):** Khung giờ săn deal đếm ngược theo TTL và trừ suất nguyên tử chống quá tải (`flashsale:slot:*`), kết hợp bảng xếp hạng Top sản phẩm hot thời gian thực (`leaderboard:hot_products`).
- **🔬 Trung tâm Soi 4 CSDL NoSQL Trực Tiếp (`Admin /nosql-lab`):**
  - **Neo4j Interactive Graph:** Vẽ trực tiếp đồ thị quan hệ `User` – `Product` – `Category` ngay trên trình duyệt Admin.
  - **Redis Live Key & TTL Inspector:** Theo dõi từng key sống (`cart:*`, `cache:*`, `flashsale:*`, `leaderboard:*`) đếm ngược từng giây + nút xóa cache tại chỗ.
  - **Apache Cassandra Live Stream:** Lọc dòng sự kiện chuỗi thời gian theo Partition Key `(actor_id, day_bucket)` & loại hành động.
  - **MongoDB Inventory & Low Dye-Lot Alerts:** Biểu đồ tồn kho theo danh mục và cảnh báo biến thể sắp hết lô nhuộm.
- **🧶 Bảng Điều Phối Xưởng Thủ Công Kanban (`Admin /orders`):** Chuyển đổi giữa dạng bảng và **bảng Kanban 7 trạng thái** hiển thị rõ yêu cầu thêu tên cá nhân hóa (*Custom Options*), thợ móc phụ trách và chuyển trạng thái 1 chạm.
- **Danh mục 20 sản phẩm đa hình (Polymorphic Pattern)** kèm ảnh chụp thực tế (`apps/web/public/images/products/`):
  - **Len sợi (`yarn`):** Quản lý mã lô nhuộm (*Dye Lot*), thành phần sợi, trọng lượng và tồn kho nguyên tử theo từng biến thể (`$elemMatch` + `$inc`).
  - **Đồ thủ công (`handmade`):** Biểu mẫu **Cá nhân hóa (Custom Options)** giới hạn tối đa 25 ký tự (thêu tên, phối màu, lời chúc).
  - **Dụng cụ (`tool`) & Bộ tự đan móc (`diy_kit`):** Thông số kích cỡ kim, độ khó và thời gian hoàn thiện.
- **Catalog và cây danh mục MongoDB.** Trang `/products` tìm kiếm toàn văn, lọc và phân trang trên API. Admin `/categories` hỗ trợ Thêm / Sửa / Xóa danh mục, thiết lập cây danh mục và mẫu thuộc tính.
- **Đặt làm riêng & Cọc 50% (`/custom-orders` ↔ `/craft`):** Khách gửi yêu cầu (ràng buộc tối thiểu +3 ngày) → Admin lập báo giá → Khách chấp nhận và báo chuyển khoản cọc 50% → Admin xác nhận cọc để chuyển sang `IN_PRODUCTION` và tự tạo đơn hàng bên Kanban (thu COD 50% còn lại).
- **Vòng đời đơn, phân quyền RBAC 5 vai trò & Thông báo Admin:** Phân quyền `owner`/`admin`, `order_staff`, `stock_staff`, `artisan`, `delivery`; thanh menu Admin hiển thị badge số đơn/việc chờ xử lý theo thời gian thực. Đơn custom đi qua `PENDING → CONFIRMED → CRAFTING → PACKAGING → SHIPPING → COMPLETED`.
- **Kiểm soát nội bộ & Kho (`/audit`, `/inventory`, `/reports`):** Nhật ký thao tác nhạy cảm hiển thị chi tiết thay đổi bằng tiếng Việt; quản lý nhà cung cấp, phiếu nhập kho, giá vốn đầu kỳ, kiểm kê và báo cáo tài chính.
- **Thanh toán COD và VNPAY Sandbox.** COD hoạt động mặc định. Sandbox cần mã merchant, khóa ký và URL IPN theo hướng dẫn nghiệm thu.
- **Đánh giá sản phẩm theo Subset Pattern:** Nhúng 3 đánh giá mới nhất (`recentReviews` với `$push` / `$sort` / `$slice: 3`) trực tiếp trong tài liệu sản phẩm và đồng bộ điểm trung bình.
- **4 MongoDB Aggregation Pipelines phục vụ quản trị:** Doanh thu & đơn hàng, thống kê sản phẩm/kho theo danh mục, top sản phẩm bán chạy và đồng bộ điểm đánh giá (`$merge`).

---

## 2. Kiến trúc Monorepo & Vai trò 4 Cơ sở dữ liệu NoSQL

```text
nosql-develop/
├── apps/
│   ├── web/                # Website khách hàng (Next.js, cổng 3000)
│   ├── admin/              # Trang quản trị & điều phối chế tác (Next.js, cổng 3001)
│   └── api/                # REST API trung tâm (NestJS, cổng 4000)
├── packages/
│   └── shared-types/       # Hợp đồng DTO, Zod schemas & tiện ích định dạng VND
├── database-scripts/
│   ├── mongodb/            # Chỉ mục (indexes/) & dữ liệu mẫu 4 danh mục, 20 sản phẩm (seed/catalog.json)
│   ├── backup/             # Script sao lưu & khôi phục volume Docker
│   └── migrations/         # Script chuẩn hóa tên collection/bảng
├── docs/                   # Báo cáo tiểu luận chuẩn HUIT, đặc tả ứng dụng, sơ đồ & video demo
├── scripts/                # Script kiểm tra tích hợp (verify-foundation.mjs)
├── test/                   # Kiểm thử cấu trúc monorepo
└── compose.yaml            # Docker Compose khởi chạy 4 CSDL NoSQL
```

| CSDL NoSQL | Phiên bản & Cổng | Vai trò trong hệ thống |
| :--- | :--- | :--- |
| **MongoDB** (Document) | `mongo:8.0` (`127.0.0.1:27018`) | Nguồn dữ liệu nghiệp vụ chính (`danh_muc`, `san_pham`, `nguoi_dung`, `don_hang`, `danh_gia`), tồn kho nguyên tử và 4 Aggregation Pipelines. |
| **Redis** (Key-Value) | `redis:8.4-alpine` (`127.0.0.1:6379`) | Giỏ hàng tạm có TTL (`cart:guest:{sessionId}` 3 ngày, `cart:user:{userId}` 14 ngày) và cache chi tiết sản phẩm (`cache:product:{slug}` 30 phút). |
| **Apache Cassandra** (Wide-Column) | `cassandra:5.0` (`127.0.0.1:9042`) | Nhật ký hành vi theo chuỗi thời gian (`handmade_activity.hoat_dong_nguoi_dung_theo_ngay`) với Partition Key & Clustering Key. |
| **Neo4j** (Graph) | `neo4j:2025.11` (`127.0.0.1:7474 / 7687`) | Đồ thị quan hệ (`User`, `Product`, `Category` với cạnh `BELONGS_TO`, `VIEWED`, `PURCHASED`, `SIMILAR_TO`) phục vụ gợi ý sản phẩm. |

> `apps/web` và `apps/admin` chỉ giao tiếp thông qua REST API của `apps/api` (`/api/v1`), không kết nối trực tiếp tới cơ sở dữ liệu.

---

## 3. Hướng dẫn cài đặt & Chạy nhanh

### Yêu cầu môi trường
- **Node.js** `>= 24` và **npm** `>= 11`
- **Docker Desktop** (có Docker Compose)

### Bước 1: Chuẩn bị mã nguồn & biến môi trường
Trên macOS/Linux (Terminal):
```bash
cp .env.example .env
npm ci
npm run build
```

Trên Windows (PowerShell):
```powershell
git clone https://github.com/sussyHoa/may-va-len-nosql.git
cd may-va-len-nosql
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd run build
```

### Bước 2: Khởi động 4 CSDL NoSQL
Mở **Docker Desktop**, sau đó chạy:
```powershell
docker compose up -d --wait --wait-timeout 300
docker compose ps
```
Đảm bảo cả 4 container (`mongodb`, `redis`, `cassandra`, `neo4j`) đều ở trạng thái **`healthy`**.

### Bước 3: Khởi động 3 ứng dụng

Trên macOS/Linux, mở ba terminal tại thư mục gốc và chạy lần lượt:
```bash
node --env-file=.env apps/api/dist/main.js
npm run start --workspace @handmade/web
npm run start --workspace @handmade/admin
```

Nếu cổng 3000 đã được ứng dụng khác sử dụng, chạy web ở cổng khác, ví dụ `cd apps/web && ../../node_modules/.bin/next start --port 3002`.

**Cách 1 — Chạy bản build sẵn (ổn định nhất cho demo/chấm bài trên Windows PowerShell):**
Mở 3 tab PowerShell tại thư mục gốc dự án và chạy mỗi tab 1 lệnh:
```powershell
# Tab 1 — Backend API (cổng 4000)
node --env-file=.env apps/api/dist/main.js

# Tab 2 — Website khách hàng (cổng 3000)
npm run start --workspace @handmade/web

# Tab 3 — Trang quản trị (cổng 3001)
npm run start --workspace @handmade/admin
```

**Cách 2 — Chạy chế độ phát triển đồng thời (Dev mode):**
```bash
node --env-file=.env ./node_modules/turbo/bin/turbo run dev --parallel --env-mode=loose
```

> Khi `apps/api` khởi động, `CatalogBootstrapService` sẽ thêm các danh mục và sản phẩm mẫu còn thiếu từ `database-scripts/mongodb/seed/catalog.json` (4 danh mục, 20 sản phẩm), không ghi đè dữ liệu đã có.

### Đường dẫn truy cập sau khi chạy
- **Website khách hàng:** http://localhost:3000
- **Trang quản trị (Admin & Artisan):** http://localhost:3001
- **Kiểm tra sức khỏe 4 CSDL (Health API):** http://localhost:4000/api/v1/health/ready
- **Neo4j Browser:** http://localhost:7474

---

## 4. Kiểm thử & Xác minh hệ thống

```powershell
# Kiểm tra kiểu tĩnh TypeScript toàn workspace (5 packages/apps)
npm run typecheck

# Chạy toàn bộ Unit Tests (50 test cases)
npm test

# Chạy End-to-End Tests trên bốn CSDL đang hoạt động
cd apps/api
node --env-file=../../.env ../../node_modules/vitest/vitest.mjs run --configLoader runner --config vitest.e2e.config.ts
cd ../..

# Kiểm tra cấu trúc monorepo
node --test test/foundation-layout.test.mjs

# Kiểm tra tích hợp trực tiếp trên cụm 4 CSDL đang chạy
node scripts/verify-foundation.mjs
```

---

## 5. Sao lưu & Bàn giao dữ liệu sang máy khác

Trên máy nguồn (sau khi dừng 3 server ứng dụng):
```bash
bash database-scripts/backup/volumes.sh backup "$HOME/handmade-nosql-snapshot"
```

Trên máy đích (chạy trước lần đầu `docker compose up`, nhớ giữ `.env` khớp thông tin đăng nhập database và không commit `.env`/snapshot lên Git):
```bash
bash database-scripts/backup/volumes.sh restore "$HOME/handmade-nosql-snapshot"
docker compose up -d --wait --wait-timeout 300
```

Nếu cần tạo chỉ mục MongoDB thủ công bằng `mongosh`:
```bash
docker exec -i handmade-nosql-mongodb-1 mongosh \
  "mongodb://handmade_admin:handmade_dev_password@127.0.0.1:27017/handmade?authSource=admin" \
  < database-scripts/mongodb/indexes/catalog-indexes.js
```

---

## 6. Dừng hệ thống

- Dừng 3 ứng dụng web: nhấn `Ctrl + C` ở từng cửa sổ terminal đang chạy.
- Dừng 4 container CSDL nhưng **giữ nguyên toàn bộ dữ liệu**:
```powershell
docker compose stop
```
- Dừng và gỡ container (vẫn giữ named volumes):
```powershell
docker compose down
```

---

## 7. Tài liệu & Sản phẩm nộp kèm (`docs/`)

- **Báo cáo tiểu luận:** `docs/Bao_Cao_Do_An_NoSQL.docx`
- **Tài liệu đặc tả ứng dụng (SRS/SDS):** `docs/Nhom_26_Dạc_Ta_Ung_Dung.docx`
- **Video demo vận hành thực tế (HD 720p):** `docs/Demo_May_Va_Len_Full_NoSQL.mp4`
- **Sơ đồ kiến trúc & ảnh chụp demo:** `docs/diagrams/`
