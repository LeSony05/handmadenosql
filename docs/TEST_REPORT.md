# Báo cáo Kiểm thử Hệ thống (Test Report)

**Dự án:** *Mây & Len — Handmade NoSQL Monorepo*

---

## 1. Chiến lược Kiểm thử (Test Strategy)

Toàn bộ tính năng trong hệ thống được phát triển theo quy trình **TDD (Red → Green → Refactor)** qua 4 lớp kiểm thử độc lập:

1. **Workspace & Infrastructure Tests (`test/foundation-layout.test.mjs`)**: Kiểm tra cấu trúc npm workspaces, quy tắc một lockfile duy nhất tại root và cấu hình healthcheck + named volumes + loopback port binding trong `compose.yaml`.
2. **Contract Tests (`packages/shared-types/test/*.test.ts`)**: Kiểm tra Zod runtime schemas cho giá nguyên VND, tồn kho không âm, phân trang, đăng ký/đăng nhập, giỏ hàng Redis, đơn hàng COD, đánh giá, log Cassandra và gợi ý Neo4j.
3. **Unit & Component Tests (`apps/api/src/**/*.spec.ts`, `apps/web/src/**/*.test.tsx`, `apps/admin/src/**/*.test.tsx`)**:
   - Kiểm tra `DatabaseHealthService`, `ProductsService`, `AuthService`, `CartsService` (TTL & gộp giỏ), `OrdersService` (chống bán vượt kho đồng thời & hủy đơn hoàn kho đúng 1 lần), `ReviewsService`, `ActivityLogsService` và `RecommendationsService` (Neo4j + fallback sang MongoDB).
   - Kiểm tra React components với Vitest + React Testing Library cho cả Customer Web và Admin Portal.
4. **End-to-End & Live Multi-DB Integration Tests (`apps/api/test/*.e2e-spec.ts` & `scripts/verify-foundation.mjs`)**: Kiểm tra toàn trình HTTP API kết nối trực tiếp tới 4 container thật (`mongodb`, `redis`, `cassandra`, `neo4j`).

---

## 2. Danh mục Kịch bản Kiểm thử Chính

| Mã Test | Mô tả kịch bản | Kết quả mong đợi | Trạng thái |
| --- | --- | --- | --- |
| `TC-01` | Kiểm tra cấu trúc Monorepo & Docker Compose 4 DB | 1 root `package-lock.json`, 4 DB có healthcheck & volume | **PASS** |
| `TC-02` | Liveness `/health/live` và Readiness `/health/ready` | `/health/live` trả 200 kể cả khi DB tắt; `/health/ready` trả 503 khi MongoDB tắt | **PASS** |
| `TC-03` | Hợp đồng giá số nguyên VND & phân trang Catalog | Chặn giá âm, giá số thực (`68000.5`), `page=0`, `sort` sai với HTTP 400 | **PASS** |
| `TC-04` | Tìm kiếm, lọc danh mục, sắp xếp & chi tiết sản phẩm MongoDB | Seed 4 danh mục & 20 sản phẩm; trả 404 cho slug không tồn tại | **PASS** |
| `TC-05` | Đăng ký, đăng nhập JWT & gộp giỏ hàng Redis có TTL | Tạo `cart:guest:{id}` (TTL 3 ngày), gộp sang `cart:user:{id}` (TTL 14 ngày) | **PASS** |
| `TC-06` | Đặt hàng COD đồng thời (Race Condition) & hủy đơn hoàn kho | 2 yêu cầu mua 2 sản phẩm khi kho còn 3: chỉ 1 đơn thành công, kho còn 1; hủy đơn hoàn kho đúng 1 lần | **PASS** |
| `TC-07` | Đánh giá đơn hàng `COMPLETED` & ghi log Cassandra | Chặn đánh giá đơn `PENDING`; ghi và truy vấn `handmade_activity.hoat_dong_nguoi_dung_theo_ngay` theo `(actor_id, day_bucket)` | **PASS** |
| `TC-08` | Gợi ý đồ thị Neo4j & cơ chế dự phòng MongoDB | Trả gợi ý từ Neo4j khi đồ thị hoạt động; tự động trả `mongodb-fallback` khi Neo4j lỗi | **PASS** |
| `TC-09` | Giao diện Customer Web & Admin Portal | Hiển thị giá `68.000đ`, chuyển tab chi tiết, lọc bảng admin, xác nhận xóa & xác nhận đơn COD | **PASS** |

## 3. Kết quả nghiệm thu ngày 05/12/2026

| Hạng mục | Kết quả lần chạy này |
| --- | --- |
| `npm.cmd run build -- --force` | 4/4 tác vụ |
| `npm.cmd run typecheck -- --force` | 5/5 tác vụ |
| `npm.cmd test -- --force` | 50/50 kiểm thử, gồm 7 hợp đồng, 30 API, 7 admin và 6 web |
| `npm.cmd run test:e2e -w @handmade/api` | 9/9 kiểm thử API, gồm tìm kiếm facet, cây danh mục, tranh một SKU còn một món, quyền sở hữu, sổ địa chỉ, tiến độ thợ, đánh giá, voucher và IPN có chữ ký bằng khóa thử |
| `node scripts/verify-foundation.mjs` | MongoDB, Redis, Cassandra và Neo4j đều trả `up`. Kiểm tra 4 danh mục, 20 sản phẩm và gợi ý trả `sourceEngine: neo4j` |
| Khởi động web và admin từ bản build | 5 trang phản hồi thành công qua HTTP, gồm lọc sản phẩm, chi tiết, giỏ hàng, danh mục và xưởng |
| Báo cáo đơn hàng theo năm và quý | API trả đủ 3 tập kết quả MongoDB, yêu cầu quý 5 trả HTTP 400 |
| `node --test test/foundation-layout.test.mjs` | 4/4. Dùng Docker Compose độc lập v2.39.4 qua biến `DOCKER_COMPOSE_BIN` |

Kịch bản VNPAY tạo URL Sandbox và truyền IPN thử trong môi trường local. API từ chối số tiền sai, xác nhận callback có chữ ký đúng và bỏ qua callback đã xử lý. Giao dịch trên cổng Sandbox và IPN qua mạng công khai cần cấu hình merchant.

### Đo độ trễ trên dữ liệu demo

Chạy 20 lượt làm nóng và 100 lượt đo tuần tự trên 20 sản phẩm. API dùng bộ nhớ đệm đã làm nóng. Phép đo bao gồm thời gian phía ứng dụng. MongoDB kiểm tra một khóa chỉ mục và một document cho truy vấn theo slug.

| Phép đo | P50 | P99 |
| --- | --- | --- |
| MongoDB `findOne({ slug })` | 1,93 ms | 2,70 ms |
| HTTP chi tiết sản phẩm | 3,00 ms | 3,72 ms |

Cần một đợt đo riêng với tải đồng thời, dữ liệu đại diện và cụm replica để xác nhận SLA và mục tiêu uptime 99,99% của đặc tả.

Đã khởi động lại lần lượt Redis, Neo4j, Cassandra và MongoDB. Mỗi dịch vụ trở về `healthy` trước khi khởi động lại dịch vụ tiếp theo. Kịch bản tích hợp sau đó đạt trên cùng bộ dữ liệu 4 danh mục, 20 sản phẩm.

Trang web từ bản build trả HTTP 200 cho cả 8 tài nguyên kit. Cả 4 PDF đọc được và cả 4 video H.264 giải mã thành công.

---

## 4. Cập nhật Kịch bản & Kết quả Kiểm thử ngày 18/12/2026

### Danh mục Test Case bổ sung (Nghiệp vụ mới & Hoàn thiện)

| Mã Test | Phân hệ | Điều kiện đầu vào / Thao tác | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| `TC-10A` | Đặt làm riêng (`/custom-orders`) | Khách đăng nhập gửi yêu cầu chọn ngày mong muốn là ngày hiện tại | API chặn với HTTP `400` (yêu cầu tối thiểu sau 3 ngày) | Trả HTTP `400` với thông báo lỗi rõ ràng | **PASS** |
| `TC-10B` | Đặt làm riêng & Cọc 50% (`/custom-orders` ↔ `/craft`) | Khách chọn ngày hợp lệ (`+5 ngày`), Admin báo giá `140.000đ`, Khách chấp nhận và bấm *"Tôi đã chuyển khoản cọc"* | Trạng thái chuyển `DEPOSIT_PENDING`, lưu `depositReportedAt` và mã tham chiếu | `afterAcceptStatus: 'DEPOSIT_PENDING'`, `depositReported: true` | **PASS** |
| `TC-10C` | Xác nhận cọc & Tạo đơn Kanban (`/craft` → `/orders`) | Admin bấm *"Xác nhận đã nhận cọc 50% & Tạo đơn"* cho yêu cầu `DEPOSIT_PENDING` | Yêu cầu chuyển `IN_PRODUCTION`, tự sinh đơn `CRAFT-...` ở `/orders` với COD = 50% còn lại | `status: 'IN_PRODUCTION'`, tạo đơn `CRAFT-MXT1FBKX-E7ED` | **PASS** |
| `TC-11A` | Quản lý Danh mục CRUD (`/categories`) | Admin Thêm (`POST`), Sửa (`PATCH`), và Xóa (`DELETE`) danh mục chưa có sản phẩm | Thêm trả `201`, Sửa trả `200`, Xóa trả `200`; chặn xóa danh mục đang có sản phẩm | `createStatus: 201`, `editStatus: 200`, `deleteStatus: 200` | **PASS** |
| `TC-11B` | Thông báo Menu Admin (`/nosql-lab/pending-counts`) | Admin đăng nhập xem sidebar trái | Hiển thị đúng số lượng đơn/yêu cầu chờ xử lý ở từng mục | API trả `200`: `{ orders: 4, craft: 1, delivery: 2, returns: 0, support: 1 }` | **PASS** |
| `TC-12` | Phân quyền RBAC & Nhật ký tiếng Việt (`/audit`) | Kiểm tra 5 vai trò (`admin`, `order_staff`, `stock_staff`, `artisan`, `delivery`) và trang `/audit` | Ẩn menu ngoài quyền; `/audit` hiển thị tên thao tác & chênh lệch Trước/Sau bằng tiếng Việt | Đã xác minh trên `admin-shell` & trang `/audit` (`HTTP 200`) | **PASS** |

### Tổng hợp kết quả chạy bộ kiểm thử (18/12/2026)

| Lệnh kiểm thử | Phạm vi | Kết quả |
| --- | --- | --- |
| `npm test` | Toàn bộ 4 workspace (`shared-types`: 9, `api`: 56, `admin`: 16, `web`: 41) | **122/122 PASS** |
| `npm run typecheck` | Kiểm tra kiểu tĩnh TypeScript toàn monorepo | **5/5 tasks PASS** |
| `npm run build` | Build production NestJS API + Next.js Web & Admin | **4/4 tasks PASS** |
| `node --test test/foundation-layout.test.mjs` | Cấu trúc monorepo, lockfile & 4 container Docker Compose | **4/4 PASS** |
| `GET /api/v1/health/ready` | Kết nối đồng thời MongoDB, Redis, Cassandra, Neo4j | **`ready` (4/4 `up`)** |
