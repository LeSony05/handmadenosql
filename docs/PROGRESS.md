# Tiến độ triển khai

> Đọc tệp này trước khi tiếp tục dự án. Kế hoạch chi tiết và checkbox nằm tại `docs/superpowers/plans/2026-11-22-foundation-catalog.md`.

## Checkpoint 2026-11-23

- Nhánh hiện tại: `develop`.
- Toàn bộ 37 bước thuộc Task 1–7 trong kế hoạch chi tiết đã được đánh dấu `[x]`.
- Task 1–7 hoàn tất qua commit `3c53ba1` (`docs: verify foundation catalog milestone`).
- Giai đoạn 6–10 hoàn tất trong commit `cfd1ffd` (`feat: complete stages 6-10 full NoSQL commerce pipeline, scripts, and reports`).
- Đã có: nền móng monorepo, health API, catalog MongoDB, web khách hàng, admin catalog, auth, Redis cart, đặt hàng và tồn kho, review, Cassandra activity log, Neo4j recommendation, UI commerce, database scripts và bộ tài liệu nộp bài.

## Xác minh gần nhất

- `npm test`: thành công; shared types 5 test, admin 7 test, web 6 test, API 21 test.
- `npm run typecheck`: thành công, 5 Turbo task.
- `npm run build`: thành công, 4 workspace.
- Docker Compose: MongoDB, Redis, Cassandra và Neo4j đều đang chạy ở trạng thái `healthy`.

## Checkpoint 2026-12-04 — Hoàn thiện A-to-Z, sửa tương thích Windows & Xuất Báo cáo Word

- Sửa lỗi entrypoint trên Windows (`apps/api/src/main.ts`) và bổ sung tự động nạp `.env`.
- Bổ sung API thống kê MongoDB Aggregation (`GET /api/v1/products/stats`), script `database-scripts/mongodb/stats-aggregation.js`, nối Redis product cache + invalidation vào `ProductsService`.
- Hoàn thiện giao diện kết nối live 4 NoSQL trên `apps/web` (nút Thêm vào giỏ Redis, ghi nhận Cassandra `VIEW_PRODUCT`/`ADD_TO_CART`, hiển thị đánh giá thật & gợi ý Neo4j) và `apps/admin` (hiển thị trạng thái 4 DB NoSQL & thống kê kho hàng MongoDB Aggregation).
- Đồng bộ phiên bản thực tế (Next.js 15.5.29, NestJS 11, React 19, Tailwind CSS 4) trong toàn bộ tài liệu.
- Xác minh toàn hệ thống trên 4 container Docker `healthy`: `npm test` (42/42), `foundation-layout` (4/4), `typecheck` (5/5), `build` (4/4), `test:e2e` (8/8) và `node scripts/verify-foundation.mjs` (`mongodb/redis/cassandra/neo4j: up`, `recommendationEngine: neo4j`).
- Xuất báo cáo Word hoàn chỉnh tại `docs/Bao_Cao_Do_An_NoSQL_May_Va_Len.docx` kèm 3 sơ đồ kiến trúc/mô hình dữ liệu/luồng nghiệp vụ tại `docs/diagrams/`.

## Quy ước tên bảng dữ liệu

- MongoDB dùng tên tiếng Việt không dấu: `danh_muc`, `san_pham`, `nguoi_dung`, `don_hang`, `danh_gia`.
- Cassandra dùng bảng `handmade_activity.hoat_dong_nguoi_dung_theo_ngay`.
- Tên hàm, biến, REST API, Redis key và Neo4j graph giữ nguyên tiếng Anh.

## Checkpoint 2026-11-24 — Việt hóa tên bảng

- Đã rename 5 MongoDB collections và giữ nguyên dữ liệu/index: `danh_muc` (4), `san_pham` (12), `nguoi_dung` (4), `don_hang` (5), `danh_gia` (2) tại thời điểm migration.
- Đã migrate Cassandra sang `handmade_activity.hoat_dong_nguoi_dung_theo_ngay`; bảng tiếng Anh cũ đã được xóa sau khi xác minh dữ liệu ở bảng mới.
- Redis key và Neo4j graph không đổi.
- Có script migration idempotent tại `database-scripts/migrations/rename-storage-tables.sh` và test khóa tên tại `apps/api/src/storage-identifiers.spec.ts`.
- Xác minh: `npm test`, `npm run typecheck`, `npm run build`, và API e2e 8/8 đều thành công.

## Checkpoint 2026-12-04 (v2) — Khớp 100% Đặc tả Nhóm 26 (`Nhom_26_Dạc_Ta_Ung_Dung.docx`)

- **Polymorphic Product, Dye Lot & Tree Category**: Bổ sung `productType` (`yarn | tool | handmade | kit`), `attributes` động, `variants[].dyeLot` (số lô nhuộm len), `recentReviews` (Subset Pattern), `ancestors` & `attributeTemplate` trên `danh_muc`, cùng Multikey Index (`variants.sku`, `variants.dyeLot`) và Weighted Text Index trong `catalog-indexes.js` + `catalog.json`.
- **Atomic Variant Stock, Custom Options & 7 trạng thái đơn hàng**: Nâng cấp `OrdersRepository` trừ tồn kho nguyên tử theo biến thể (`$elemMatch` + `variants.$.stock` kèm fallback), hỗ trợ `customOptions` (tên thêu tối đa 25 ký tự) trong giỏ hàng Redis & Snapshot `don_hang`, vòng đời 7 trạng thái (`PENDING → CONFIRMED → CRAFTING → PACKAGING → SHIPPING → COMPLETED / CANCELLED`) kèm `statusHistory`, `craftingAssignedTo`, `VNPAY_QR`, vai trò `artisan`, endpoint `GET /api/v1/orders/:codeOrId/tracking`, và kiểm tra RBAC Bearer JWT trên `PATCH /api/v1/orders/:codeOrId/status`.
- **Subset Pattern Review & 4 Aggregation Pipelines**: Tự động `$push/$sort/$slice: 3` vào `san_pham.recentReviews` + đồng bộ `ratingAverage`/`ratingCount` khi tạo review (hỗ trợ tối đa 3 ảnh `jpg/png/webp`); bổ sung đủ 4 Aggregation Pipelines (Doanh thu & AOV theo tháng, Top 5 cuộn len bán chạy, Tỷ lệ đơn Custom vs Mua sẵn bằng `$facet`, Đồng bộ rating bằng `$merge`) tại `GET /api/v1/orders/analytics`, `POST /api/v1/reviews/sync-ratings` và `database-scripts/mongodb/stats-aggregation.js`.
- **UI/UX Web & Admin (`ui-ux-pro-max`)**: Hiển thị Dye Lot, form Custom Options, chọn COD/VNPAY QR, Timeline chế tác `statusHistory` và grid responsive trên `apps/web`; bổ sung bộ lọc/thao tác 7 trạng thái, gán thợ thủ công và bảng 4 Aggregation Pipelines trên `apps/admin`.
- **Xác minh thực tế**: `npm run typecheck` (5/5), `npm test` (46/46: shared-types 7, api 26, admin 7, web 6), `foundation-layout` (4/4) và `npm run build` (4/4) đều pass 100%.
