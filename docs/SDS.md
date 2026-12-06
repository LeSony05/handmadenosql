# Đặc tả Thiết kế Phần mềm (SDS — Software Design Specification)

**Dự án:** Hệ thống Thương mại Điện tử *Mây & Len — Handmade NoSQL*

## 1. Kiến trúc Tổng thể (System Architecture)

- `apps/web` (Next.js :3000) và `apps/admin` (Next.js :3001) chỉ gọi HTTP REST tới `apps/api` (NestJS :4000) và dùng chung hợp đồng kiểu tĩnh + Zod schema từ `packages/shared-types`.
- `apps/api` kết nối tới 4 CSDL NoSQL chạy trên Docker Compose:
  - **MongoDB 8.0**: Lưu dữ liệu nghiệp vụ chính (`danh_muc`, `san_pham`, `nguoi_dung`, `don_hang`, `danh_gia`).
  - **Redis 8.4**: Lưu giỏ hàng có TTL (`cart:guest:*`, `cart:user:*`) và bộ nhớ đệm (`cache:product:*`).
  - **Cassandra 5.0**: Lưu nhật ký hoạt động chuỗi thời gian (`handmade_activity.hoat_dong_nguoi_dung_theo_ngay`).
  - **Neo4j 2025.11**: Lưu đồ thị quan hệ (`User`, `Product`, `Category`) và truy vấn gợi ý đa chặng.

## 2. Thiết kế Mô-đun trong `apps/api`

- `HealthModule`: Kiểm tra liveness (`/health/live`) và readiness (`/health/ready`) của cả 4 CSDL NoSQL.
- `CategoriesModule` & `ProductsModule`: Tìm kiếm, lọc, sắp xếp, phân trang, CRUD sản phẩm và bổ sung các sản phẩm mẫu còn thiếu từ bộ seed 20 sản phẩm vào MongoDB mà không ghi đè dữ liệu hiện có.
- `AuthModule`: Đăng ký, đăng nhập, băm mật khẩu `scrypt` và phát hành/xác thực JWT HS256 trên MongoDB `nguoi_dung`.
- `CartsModule`: Quản lý giỏ khách `cart:guest:{sessionId}`, giỏ thành viên `cart:user:{userId}`, gộp giỏ và cache `cache:product:{slug}` trên Redis kèm TTL.
- `OrdersModule`: Đặt hàng COD, trừ tồn kho nguyên tử (`stock: { $gte: quantity }`), hủy đơn `PENDING` hoàn kho 1 lần, kích hoạt side-effects không chặn sang Redis/Cassandra/Neo4j.
- `ReviewsModule`: Kiểm tra đơn hàng `COMPLETED` trước khi ghi đánh giá vào MongoDB `danh_gia` và hỗ trợ Admin phản hồi.
- `ActivityLogsModule`: Ghi và truy vấn log thời gian theo `(actor_id, day_bucket)` trên bảng Cassandra `handmade_activity.hoat_dong_nguoi_dung_theo_ngay`.
- `RecommendationsModule`: Truy vấn đồ thị đa chặng trên Neo4j và tự động fallback sang MongoDB khi Neo4j ngừng hoạt động.
