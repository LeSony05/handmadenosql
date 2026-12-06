# Báo cáo Kết quả Thực hiện Đồ án Cuối kỳ Học phần Dữ liệu NoSQL (Final Report)

**Đề tài:** Xây dựng Hệ thống Thương mại Điện tử Len sợi & Sản phẩm Thủ công Đa Cơ sở Dữ liệu NoSQL (*Mây & Len — Handmade NoSQL*)

---

## 1. Tóm tắt Kết quả Đạt được

Nhóm đã hoàn thành hệ thống thương mại điện tử sử dụng **100% cơ sở dữ liệu NoSQL** (không dùng RDBMS làm cơ sở dữ liệu chính), vận hành trên kiến trúc Monorepo gồm 3 ứng dụng (`apps/web`, `apps/admin`, `apps/api`) và 4 hệ CSDL NoSQL chạy trong Docker Compose với dữ liệu bền vững trên named volumes:

1. **MongoDB (`mongo:8.0`) — Document Database:**
   - Lưu trữ 5 collections nghiệp vụ chính: `danh_muc`, `san_pham`, `nguoi_dung`, `don_hang`, `danh_gia`.
   - Đáp ứng đầy đủ CRUD, tìm kiếm văn bản, lọc theo danh mục, sắp xếp 4 chế độ, phân trang, kiểm soát tồn kho nguyên tử và hoàn kho an toàn khi hủy đơn COD.
2. **Redis (`redis:8.4-alpine`) — Key-Value Store:**
   - Quản lý 3 nhóm key có thời gian sống (TTL): `cart:guest:{sessionId}` (3 ngày), `cart:user:{userId}` (14 ngày) và `cache:product:{slug}` (30 phút).
   - Hỗ trợ gộp giỏ hàng tự động khi khách vãng lai đăng nhập.
3. **Apache Cassandra (`cassandra:5.0`) — Column-Family Store:**
   - Sở hữu keyspace riêng `handmade_activity` và bảng `hoat_dong_nguoi_dung_theo_ngay`.
   - Thiết kế Composite Partition Key `(actor_id, day_bucket)` và Clustering Key `occurred_at DESC, event_id ASC` phục vụ truy vấn lịch sử xem sản phẩm, tìm kiếm và đặt hàng theo người dùng và ngày.
4. **Neo4j (`neo4j:2025.11-community`) — Graph Database:**
   - Xây dựng 3 nhãn node (`User`, `Product`, `Category`) và 4 kiểu quan hệ (`BELONGS_TO`, `VIEWED`, `PURCHASED`, `SIMILAR_TO`).
   - Cung cấp API gợi ý sản phẩm kết hợp đồng thời mối quan hệ danh mục và hành vi mua/xem chung, kèm cơ chế fallback tự động về MongoDB khi Neo4j bảo trì.

---

## 2. Đối chiếu với Yêu cầu Đề bài (`HD_DoAn_NoSQL.docx`)

| Hạng mục yêu cầu | Yêu cầu tối thiểu của học phần | Kết quả thực hiện trong đồ án |
| --- | --- | --- |
| **MongoDB** | Tối thiểu 2 collections, dữ liệu mẫu JSON, CRUD, lọc/tìm kiếm/sắp xếp | **5 collections** (`danh_muc`, `san_pham`, `nguoi_dung`, `don_hang`, `danh_gia`), seed JSON 4 danh mục & 20 sản phẩm, đầy đủ CRUD, lọc, tìm kiếm, sắp xếp & thống kê. |
| **Redis** | Tối thiểu 2 nhóm key-value, có giỏ hàng/cache và thời gian hết hạn (TTL) | **3 nhóm key-value** (`cart:guest:*`, `cart:user:*`, `cache:product:*`) với TTL tường minh và chức năng gộp giỏ. |
| **Cassandra** | Keyspace riêng, tối thiểu 1 bảng log có partition key & clustering key, truy vấn theo user/ngày/loại | Keyspace `handmade_activity`, bảng `hoat_dong_nguoi_dung_theo_ngay` với partition key `(actor_id, day_bucket)` và clustering key `occurred_at DESC`. |
| **Neo4j** | Tối thiểu 2 loại node, 3 loại quan hệ, có script tạo và truy vấn | **3 loại node** (`User`, `Product`, `Category`), **4 loại quan hệ** (`BELONGS_TO`, `VIEWED`, `PURCHASED`, `SIMILAR_TO`), script Cypher và REST API gợi ý. |
| **Hồ sơ nộp** | Source code, scripts cho từng DB, SRS, SDS, Database Model, Kiểm thử, Báo cáo | Đầy đủ trong repository `handmade-nosql/` (`apps/`, `packages/`, `database-scripts/`, `docs/`, `scripts/`). |
