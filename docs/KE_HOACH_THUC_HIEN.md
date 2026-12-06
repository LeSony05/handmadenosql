# Kế hoạch xây dựng website Handmade NoSQL

> **Dành cho tác nhân triển khai:** Bắt buộc sử dụng `superpowers:subagent-driven-development` hoặc `superpowers:executing-plans` và thực hiện lần lượt từng đầu việc có checkbox.

**Mục tiêu:** Xây dựng website bán len và sản phẩm handmade theo cấu trúc monorepo của VexGo, dùng MongoDB, Redis, Cassandra và Neo4j, có đủ source code, script database, kiểm thử và tài liệu để nộp đồ án.

**Kiến trúc:** Repository gồm ba ứng dụng độc lập: website khách hàng, trang quản trị và NestJS API. MongoDB lưu dữ liệu nghiệp vụ chính; Redis lưu giỏ hàng và cache; Cassandra lưu lịch sử hoạt động; Neo4j tạo quan hệ và gợi ý sản phẩm. Bốn database chạy local bằng Docker Compose và lưu dữ liệu trong named volumes.

**Công nghệ:** Node.js ≥ 24, npm 11, TypeScript, Next.js 15 (15.5.29), React 19, Tailwind CSS 4, NestJS 11, MongoDB 8.0, Redis 8.4, Cassandra 5.0, Neo4j 2025.11, Docker Compose, Vitest và React Testing Library.

**Thiết kế chi tiết:** `docs/superpowers/specs/2026-11-22-handmade-nosql-design.md`

## Nguyên tắc bắt buộc

- Không sử dụng cơ sở dữ liệu quan hệ làm nguồn dữ liệu chính.
- Dùng cấu trúc `apps/web`, `apps/admin`, `apps/api` tương tự VexGo.
- Chỉ có một `package-lock.json` tại thư mục gốc.
- Frontend và admin không được kết nối trực tiếp database; mọi dữ liệu đi qua API.
- Dữ liệu hoàn chỉnh của đơn hàng chỉ lưu tại MongoDB, không phụ thuộc Redis.
- Cassandra và Neo4j lỗi không được làm hỏng đơn hàng đã ghi thành công.
- Giữ nguyên prototype `/Users/nhuy/Documents/NoSQL/handmade` làm tài liệu tham khảo giao diện.
- Mỗi chức năng phải có test thất bại trước, sau đó mới viết code để test chạy thành công.

## Trọng tâm kiểm tra

- Dừng và khởi động lại container không được làm mất dữ liệu trong named volume.
- Chỉ MongoDB bị lỗi mới làm API nghiệp vụ không sẵn sàng; Redis, Cassandra hoặc Neo4j phải có trạng thái và phương án dự phòng rõ ràng.
- Giá tiền phải dùng số nguyên VND, không dùng số thực.
- Không được bán vượt tồn kho khi hai yêu cầu đặt hàng xảy ra gần đồng thời.
- API phải trả lỗi ổn định cho dữ liệu không hợp lệ, sản phẩm không tồn tại và truy vấn phân trang sai.

---

## Công việc làm đầu tiên

### Giai đoạn 1 Nền móng monorepo và Docker

**Đầu ra:** Repository Git chạy được, có ba workspace và bốn database báo trạng thái healthy.

**Tệp chính:**

- `package.json`
- `package-lock.json`
- `turbo.json`
- `.env.example`
- `compose.yaml`
- `apps/web/package.json`
- `apps/admin/package.json`
- `apps/api/package.json`
- `test/foundation-layout.test.mjs`

- [x] Viết test kiểm tra cấu trúc workspace, root scripts, Compose services và quy tắc chỉ có một lockfile.
- [x] Chạy test và xác nhận test thất bại vì chưa có cấu trúc.
- [x] Khởi tạo Git trong `/Users/nhuy/Documents/NoSQL/handmade-nosql`.
- [x] Tạo npm workspaces gồm `apps/*` và `packages/*`.
- [x] Tạo package `@handmade/web`, `@handmade/admin`, `@handmade/api`, `@handmade/shared-types`.
- [x] Tạo `compose.yaml` cho MongoDB, Redis, Cassandra và Neo4j.
- [x] Thêm health check, named volume và chỉ publish port trên `127.0.0.1`.
- [x] Tạo `.env.example`, không ghi mật khẩu thật vào Git.
- [x] Cài dependency từ thư mục gốc và tạo duy nhất một `package-lock.json`.
- [x] Chạy lại test cấu trúc và xác nhận thành công.
- [x] Chạy `docker compose config` để kiểm tra cú pháp.
- [x] Chạy `docker compose up -d` và xác nhận bốn database hoạt động.
- [x] Commit: `chore: establish handmade monorepo`.

### Giai đoạn 2 Health API và kết nối database

**Đầu ra:** NestJS API có endpoint kiểm tra tiến trình và trạng thái bốn database.

- [x] Tạo `GET /api/v1/health/live` để kiểm tra API đang chạy.
- [x] Tạo `GET /api/v1/health/ready` để kiểm tra MongoDB, Redis, Cassandra và Neo4j.
- [x] Viết unit test cho trạng thái `up`, `down`, `not-configured`.
- [x] MongoDB lỗi phải trả readiness thất bại.
- [x] Redis, Cassandra hoặc Neo4j lỗi phải được báo cáo nhưng không làm liveness thất bại.
- [x] Viết test e2e cho hai endpoint.
- [x] Commit: `feat(api): add database health checks`.

### Giai đoạn 3 Catalog sản phẩm với MongoDB

**Đầu ra:** API CRUD sản phẩm và danh mục, có tìm kiếm, lọc, sắp xếp, phân trang và dữ liệu mẫu.

- [x] Thiết kế collection `danh_muc` và `san_pham`.
- [x] Tạo index cho slug, tên, danh mục, giá, trạng thái và ngày tạo.
- [x] Seed tối thiểu 4 danh mục và 12 sản phẩm từ prototype.
- [x] Tạo API danh sách, chi tiết, tạo, sửa và xóa sản phẩm.
- [x] Thêm lọc danh mục, tìm kiếm tên, sắp xếp giá và phân trang.
- [x] Viết unit test service và e2e test API.
- [x] Commit: `feat(api): add MongoDB product catalog`.

### Giai đoạn 4 Website khách hàng

**Đầu ra:** Trang chủ, danh sách và chi tiết sản phẩm sử dụng dữ liệu thật từ API.

- [x] Chuyển design token và bố cục cần thiết từ prototype sang Next.js.
- [x] Làm trang chủ và khu vực sản phẩm nổi bật.
- [x] Làm trang danh sách có tìm kiếm, lọc và sắp xếp.
- [x] Làm trang chi tiết có biến thể, tồn kho, tab thông tin và sản phẩm liên quan.
- [x] Có loading, empty, error và not-found state.
- [x] Kiểm tra responsive desktop và mobile.
- [x] Commit: `feat(web): migrate customer catalog`.

### Giai đoạn 5 Trang quản trị catalog

**Đầu ra:** Admin có thể xem, tạo, sửa và xóa sản phẩm.

- [x] Tạo layout admin riêng.
- [x] Tạo bảng sản phẩm có lọc và phân trang.
- [x] Tạo form sản phẩm và quản lý biến thể, giá, tồn kho.
- [x] Hiển thị validation và phản hồi thao tác rõ ràng.
- [x] Viết component test cho bảng và form.
- [x] Commit: `feat(admin): add product management`.

## Các mốc tiếp theo (Đã hoàn thành)

### Giai đoạn 6 Authentication và Redis cart

- [x] Đăng ký, đăng nhập, JWT access/refresh token và phân quyền Customer/Admin.
- [x] Giỏ khách `cart:guest:{sessionId}` và giỏ người dùng `cart:user:{userId}`.
- [x] TTL rõ ràng, gộp giỏ sau đăng nhập và cache sản phẩm `cache:product:{slug}`.

### Giai đoạn 7 Đặt hàng và tồn kho

- [x] Thanh toán COD, snapshot giá, kiểm tra tồn kho và trừ tồn kho nguyên tử.
- [x] Lịch sử đơn hàng, hủy đơn `PENDING` và hoàn tồn kho đúng một lần.
- [x] Admin xác nhận và cập nhật trạng thái đơn hàng.

### Giai đoạn 8 Đánh giá và Cassandra activity log

- [x] Đánh giá sản phẩm sau khi đơn hoàn thành (`COMPLETED`).
- [x] Keyspace `handmade_activity` và bảng `hoat_dong_nguoi_dung_theo_ngay`.
- [x] Log xem sản phẩm và tìm kiếm với partition key `(actor_id, day_bucket)`, clustering key `occurred_at DESC` và truy vấn theo người dùng, thời gian.

### Giai đoạn 9 Neo4j recommendation

- [x] Node `User`, `Product`, `Category`.
- [x] Quan hệ `VIEWED`, `PURCHASED`, `BELONGS_TO` và `SIMILAR_TO`.
- [x] API gợi ý sản phẩm cùng danh mục, đã được người tương tự xem hoặc mua.
- [x] Có fallback sang MongoDB khi Neo4j không hoạt động.

### Giai đoạn 10 Kiểm thử và tài liệu nộp

- [x] Unit test, API test, integration test và end-to-end test.
- [x] Scripts MongoDB, Redis, Cassandra và Neo4j.
- [x] SRS (`docs/SRS.md`), SDS (`docs/SDS.md`), Database Model (`docs/DATABASE_MODEL.md`), Test Report (`docs/TEST_REPORT.md`), Final Report (`docs/FINAL_REPORT.md`) và Group Report (`docs/GROUP_REPORT.md`).
- [x] README chứa hướng dẫn cài đặt, seed, chạy, demo và dừng hệ thống.

## Điều kiện hoàn thành từng giai đoạn

- Test mới đã được quan sát thất bại vì tính năng chưa tồn tại.
- Code tối thiểu đã làm test chạy thành công.
- Toàn bộ test hiện có vẫn thành công.
- Typecheck, build và linter không có lỗi chưa báo cáo.
- Có một commit riêng, dễ review và có thể quay lại.
- README hoặc tài liệu liên quan đã được cập nhật.

## Kế hoạch chi tiết đang dùng

Kế hoạch TDD theo từng tệp và lệnh kiểm tra nằm tại `docs/superpowers/plans/2026-11-22-foundation-catalog.md`.

