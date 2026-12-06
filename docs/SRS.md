# Đặc tả Yêu cầu Phần mềm (SRS — Software Requirements Specification)

**Tên đề tài:** Hệ thống Thương mại Điện tử Len sợi & Sản phẩm Thủ công Đa Cơ sở Dữ liệu NoSQL (*Mây & Len — Handmade NoSQL*)  
**Hướng đồ án:** Xây dựng ứng dụng sử dụng hoàn toàn NoSQL (MongoDB, Redis, Cassandra, Neo4j), không sử dụng CSDL quan hệ làm CSDL chính.

## 1. Giới thiệu & Mục tiêu Hệ thống

Hệ thống **Mây & Len** cung cấp nền tảng mua sắm trực tuyến và quản trị kho hàng cho các mặt hàng len sợi, kim móc, bộ kit DIY và quà tặng thủ công trên kiến trúc Monorepo gồm 3 ứng dụng độc lập:

1. **Customer Web (`apps/web`)**: Giao diện khách hàng khám phá sản phẩm, lọc/tìm kiếm, xem chi tiết biến thể, giỏ hàng Redis, thanh toán COD, theo dõi đơn hàng, viết đánh giá và xem gợi ý sản phẩm Neo4j.
2. **Admin Portal (`apps/admin`)**: Trang quản trị danh mục sản phẩm, biến thể, tồn kho, xác nhận/hủy đơn hàng COD, phản hồi đánh giá và quản lý tài khoản người dùng.
3. **REST API (`apps/api`)**: Modular NestJS Monolith điều phối truy cập tới MongoDB, Redis, Cassandra và Neo4j qua các cổng giao tiếp (ports & adapters) có cơ chế fallback an toàn.

## 2. Yêu cầu Chức năng (Functional Requirements)

- **FR-01 (Khám phá & Quản lý Danh mục Sản phẩm — MongoDB + Redis Cache):** Hiển thị 4 danh mục (`len-soi`, `bo-kit-diy`, `handmade`, `dung-cu`) và danh sách sản phẩm kèm biến thể màu sắc, kích cỡ, giá VND và tồn kho; hỗ trợ tìm kiếm, lọc, sắp xếp (`popular`, `newest`, `price-asc`, `price-desc`), phân trang và cache `cache:product:{slug}` (TTL `1800s`).
- **FR-02 (Xác thực Người dùng & Giỏ hàng Có Thời hạn — MongoDB + Redis):** Đăng ký/đăng nhập băm mật khẩu `scrypt`, phát hành JWT Access/Refresh Token; lưu giỏ khách `cart:guest:{sessionId}` (TTL 3 ngày) và giỏ thành viên `cart:user:{userId}` (TTL 14 ngày); tự động gộp giỏ khi đăng nhập.
- **FR-03 (Đặt hàng COD & Kiểm soát Tồn kho Nguyên tử — MongoDB):** Lưu snapshot bất biến vào đơn hàng; trừ tồn kho nguyên tử có điều kiện `stock: { $gte: quantity }` chống bán vượt kho; hủy đơn `PENDING` hoàn trả tồn kho đúng một lần.
- **FR-04 (Đánh giá Đã Mua & Nhật ký Hoạt động Thời gian — MongoDB + Cassandra):** Chỉ cho phép đánh giá đơn hàng `COMPLETED`; ghi log `VIEW_PRODUCT`, `SEARCH_CATALOG`, `ADD_TO_CART`, `PLACE_ORDER` vào keyspace `handmade_activity` của Cassandra.
- **FR-05 (Gợi ý Đồ thị & Dự phòng — Neo4j + MongoDB Fallback):** Truy vấn đồ thị Neo4j qua các cạnh `BELONGS_TO`, `VIEWED`, `PURCHASED`, `SIMILAR_TO` và tự động fallback sang MongoDB khi Neo4j bảo trì.
