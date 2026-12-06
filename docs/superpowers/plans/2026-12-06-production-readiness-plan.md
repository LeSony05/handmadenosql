# Kế Hoạch Hoàn Thiện Vận Hành Thực Tế — Mây & Len (Codex Execution Plan)

> **Mục đích tài liệu:** Kế hoạch triển khai chi tiết theo từng giai đoạn (P0 → P1 → P2) để chuyển dự án **Mây & Len** từ mức đồ án sang web thương mại điện tử bán đồ thủ công & len sợi vận hành chuyên nghiệp.  
> **Đối tượng thực thi:** Codex / Coding Agent hoặc nhóm phát triển.  
> **Thứ tự triển khai bắt buộc:**  
> `Phase 0 (Preflight: Git, MongoDB Replica Set, DB Test E2E & Kiểm kê dịch vụ ngoài)` → `Phase 1 (Đơn hàng + Tồn kho + Voucher + Luật cá nhân hóa)` → `Phase 2 (Tài khoản + Bảo mật API)` → `Phase 3 (VNPAY trọn luồng + Hết hạn + Đối soát)` → `Phase 4 (Giao hàng + Phí ship + Tách COD)` → `Phase 5 (Email tự động)` → `Phase 6 (Checkout rõ ràng + Sau bán/Đổi trả)` → `Phase 7 (Kho/Ảnh/SP + CSKH & Pháp lý)` → `Phase 8 (Tích hợp API vận chuyển GHN)` → `Phase 9 (Vận hành Production & Release Gate)`.

---

## 0. Quy ước & Nguyên tắc bắt buộc cho Codex

1. **Kiến trúc hiện tại của workspace:**
   - Monorepo Turborepo:
     - `packages/shared-types`: Zod schemas & TypeScript contracts dùng chung (`catalog.ts`, `commerce.ts`).
     - `apps/api`: NestJS 11 + Mongoose (MongoDB) + Redis (`redis-kv.service.ts`) + Neo4j + Cassandra + Vitest/Supertest.
     - `apps/web`: Next.js storefront (`src/app/(shop)/...`, `src/features/...`).
     - `apps/admin`: Next.js admin & artisan portal (`src/app/...`, `src/features/...`).
2. **Single Source of Truth cho validation:** Mọi DTO/contract mới hoặc sửa đổi **phải khai báo trong `packages/shared-types`** rồi tái sử dụng ở cả `apps/api`, `apps/web`, `apps/admin`.
3. **Zero Trust với client:** API **luôn tự tính lại** đơn giá theo SKU/biến thể, tạm tính (`subtotalVnd`), phí vận chuyển (`shippingFeeVnd`), giảm giá (`discountVnd`), tổng thanh toán (`totalVnd`). Mọi giá trị tiền gửi từ trình duyệt đều bị bỏ qua.
4. **Kiểm chứng đầy đủ sau mỗi Phase (gồm cả E2E trên DB test riêng):**
   - Hoàn thành **từng Phase độc lập**, không nhảy bước.
   - Sau mỗi Phase bắt buộc chạy và pass:
     ```bash
     npm run typecheck
     npm run test
     npm run test:e2e -w @handmade/api
     npm run build
     ```
   - Các bài test E2E, transaction và concurrency (tranh mua sản phẩm còn 1 chiếc) **phải chạy trên database test riêng** (VD: `handmade_test` thông qua `MONGODB_TEST_URI`), tuyệt đối không ghi đè dữ liệu phát triển/production.
5. **Trung thực về trạng thái hoàn thành (2 mức nghiệm thu):**
   - Mọi Phase phải phân tách rõ hai trạng thái trong `docs/PROGRESS_PRODUCTION_PLAN.md` và báo cáo cuối:
     - **`CODE_AND_AUTO_TESTS_PASSED`**: Code, unit test, integration test, concurrency test và API E2E (mock dịch vụ ngoài) đều đã chạy thực tế và pass 100%.
     - **`STAGING_AND_EXTERNAL_VERIFIED`**: Chỉ đánh dấu khi đã chạy nghiệm thu thực tế trên dịch vụ ngoài / môi trường HTTPS staging (VNPAY Sandbox HTTPS, SMTP/Resend thật, S3/R2 thật, GHN Sandbox/Prod thật, diễn tập restore backup). Nếu môi trường chưa có credential/staging thì ghi rõ `PENDING_EXTERNAL_ENV` cùng danh sách điều kiện còn thiếu — **tuyệt đối không báo "đã kiểm thử tích hợp thực tế" khi mới chạy mock**.
6. **Quản lý bí mật & phạm vi:**
   - Không hardcode bí mật (JWT secret, VNPAY secret, SMTP password, GHN token) trong code; luôn khai báo qua `.env.example` và `apps/api/src/config/environment.ts`.
   - Không mở rộng thêm tính năng marketing/quảng cáo trước khi hoàn tất toàn bộ **P0 (Phase 0 → Phase 4)**.

---

## Phase 0: Preflight — Kiểm tra Git, MongoDB Replica Set, E2E & Dịch vụ ngoài

**Mục tiêu:** Chuẩn bị nền tảng kiểm chứng trung thực trước khi sửa code Phase 1.

**Công việc chi tiết:**
1. **Kiểm tra Git:**
   - Kiểm tra xem thư mục dự án có `.git` hay không.
   - Nếu **chưa có `.git`**: ghi nhận rõ trong `docs/PROGRESS_PRODUCTION_PLAN.md`; nếu được phép thì chạy `git init` + commit baseline ban đầu (không đẩy lên remote, không ghi đè lịch sử nếu repo thực tế đã tồn tại ở nơi khác), hoặc bỏ qua bước tạo commit hash nếu người dùng không muốn khởi tạo `.git` mới.
2. **Nâng cấp MongoDB local lên Replica Set để kiểm chứng Transaction thật:**
   - Cập nhật `compose.yaml` (và script khởi tạo nếu cần) để `mongodb` chạy ở chế độ single-node replica set (`--replSet rs0` + keyfile/auth + `rs.initiate`) và cập nhật `MONGODB_URI` / `MONGODB_TEST_URI` hỗ trợ `replicaSet=rs0` (vẫn giữ tương thích khi chạy standalone nếu chưa bật Docker).
   - Xác nhận transaction đa tài liệu (multi-document transaction) hoạt động thực tế trong bài test trên DB test riêng (`handmade_test`).
3. **Kiểm tra runner `test:e2e` & kiểm kê dịch vụ ngoài:**
   - Chạy thử baseline `npm run typecheck`, `npm run test`, `npm run test:e2e -w @handmade/api`, `npm run build` để chốt mốc ban đầu.
   - Kiểm tra sự hiện diện (chỉ kiểm tra có/không, không in giá trị secret) của các biến môi trường dịch vụ ngoài: VNPAY Sandbox + HTTPS staging URL, SMTP/Resend, S3/R2, GHN, Sentry. Ghi bảng kiểm kê vào `docs/PROGRESS_PRODUCTION_PLAN.md`.

**Definition of Done (Phase 0):** Đã có `docs/PROGRESS_PRODUCTION_PLAN.md` ghi rõ hiện trạng Git, MongoDB Replica Set, baseline test/e2e và bảng điều kiện dịch vụ ngoài nào sẵn sàng / chưa có.

---

## P0 — BẮT BUỘC TRƯỚC KHI NHẬN ĐƠN THẬT

### Phase 1: Chốt đơn hàng, tồn kho, voucher & luật đơn cá nhân hóa

**Mục tiêu:** Đảm bảo luồng đặt hàng nhất quán 100%, chống trùng đơn, chống âm kho khi mua đồng thời, khóa vòng đời trạng thái đơn hàng, và áp luật nghiệp vụ riêng cho sản phẩm cá nhân hóa (`customOptions`).

**Files trọng tâm:**
- `packages/shared-types/src/commerce.ts`
- `packages/shared-types/src/catalog.ts`
- `apps/api/src/modules/orders/order.schema.ts`
- `apps/api/src/modules/orders/orders.controller.ts`
- `apps/api/src/modules/orders/orders.service.ts`
- `apps/api/src/modules/orders/orders.repository.ts`
- `apps/api/src/modules/vouchers/voucher.schema.ts`
- `apps/api/src/modules/vouchers/vouchers.module.ts`
- `apps/api/src/modules/orders/orders.service.spec.ts`
- `apps/web/src/features/commerce/customer-commerce-hub.tsx`

**Công việc chi tiết:**
1. **Thống nhất validation Web & API (`packages/shared-types`):**
   - Chuẩn hóa regex SĐT Việt Nam, địa chỉ (tỉnh/thành, quận/huyện, phường/xã, số nhà), SKU biến thể, số lượng (`1..99`), tồn kho (`>= 0`), voucher (thời hạn `startsAt`/`expiresAt`, `usageLimit`, `perUserLimit`, `minOrderVnd`, `maxDiscountVnd`).
   - Áp `safeParse` thống nhất ở cả form Web/Admin và NestJS API; trả lỗi 400 có cấu trúc `{ message, fieldErrors }`.
2. **Idempotency chống tạo đơn trùng (double-click / retry mạng):**
   - Hỗ trợ header `Idempotency-Key` (UUID v4) trên `POST /api/v1/orders` và `POST /api/v1/orders/checkout`.
   - Lưu `idempotencyKey` kèm unique sparse index `(userId, idempotencyKey)` trên collection `don_hang` (và/hoặc lock ngắn hạn trên Redis TTL 24h).
   - Nếu request lặp lại với cùng `idempotencyKey` và cùng payload → trả về chính đơn hàng đã tạo, **không trừ tồn kho và không dùng voucher lần 2**. Nếu khác payload → trả `409 Conflict`.
   - Trên `apps/web`, tạo `idempotencyKey` theo phiên checkout và khóa nút "Đặt hàng" khi đang submit.
3. **Nhất quán tạo đơn – trừ tồn – dùng voucher:**
   - Bổ sung giới hạn lượt dùng thực tế cho `Voucher` (`usageLimit`, `perUserLimit`, `startsAt`, `expiresAt`, `usedByUserIds` hoặc collection `voucher_usages` với unique index `(voucherCode, orderCode)`).
   - Trừ lượt voucher theo kiểu atomic (`findOneAndUpdate` với điều kiện `active: true`, còn hạn, `usedCount < usageLimit`) **trước khi** tạo đơn — thay vì `incrementUsedCount` lỏng lẻo sau khi tạo đơn như hiện tại.
   - Bọc toàn bộ cụm *reserve stock → claim voucher → create order* trong **MongoDB Session/Transaction** khi kết nối hỗ trợ replica set, đồng thời giữ fallback compensation (hoàn kho + nhả voucher) có logging cảnh báo nếu hoàn tác lỗi.
4. **Khóa vòng đời trạng thái đơn hàng (Order State Machine):**
   - Định nghĩa bảng chuyển trạng thái hợp lệ rõ ràng trong `packages/shared-types` và thực thi ở `OrdersService.updateOrderStatus` & `cancelOrder`:
     - `PENDING` → `CONFIRMED` | `CANCELLED`
     - `CONFIRMED` → `CRAFTING` | `PACKAGING` | `CANCELLED`
     - `CRAFTING` → `PACKAGING` | `CANCELLED` (chỉ admin hủy được, khách **không được tự hủy**)
     - `PACKAGING` → `SHIPPING`
     - `SHIPPING` → `DELIVERED` | `DELIVERY_FAILED` | `RETURNED` (mở rộng đầy đủ ở Phase 4)
     - `DELIVERED` → `COMPLETED`
   - Chặn chuyển sang `CONFIRMED` / `CRAFTING` / `SHIPPING` nếu đơn `VNPAY_QR` chưa có `paymentStatus === 'PAID'`.
5. **Quy tắc nghiệp vụ đơn cá nhân hóa (`customOptions`):**
   - Nếu bất kỳ item nào trong đơn có `customOptions` không rỗng (`engravedName`, `embroideryColor`, `dressColor`, `note`):
     - API **từ chối `paymentMethod === 'COD'`** (`400 BadRequestException`: "Đơn hàng cá nhân hóa yêu cầu thanh toán trước qua VNPAY").
     - Khách hàng **không được gọi `POST /orders/:codeOrId/cancel`** khi trạng thái đơn đã sang `CRAFTING` trở đi (`409 ConflictException`).
     - Trên `apps/web` checkout UI: tự động ẩn/disable tùy chọn `COD` kèm ghi chú rõ ràng khi giỏ hàng có sản phẩm cá nhân hóa.

**Test bắt buộc:**
- Unit test & integration test cho Idempotency (gửi 2 request cùng `Idempotency-Key` đồng thời → chỉ tạo 1 đơn, trừ kho 1 lần).
- **Concurrency test:** 2 khách đồng thời đặt sản phẩm còn `stock = 1` (cả biến thể SKU và không biến thể) → đúng 1 request thành công (`201`), 1 request lỗi `409`, tồn kho cuối cùng bằng `0` (không âm).
- Test voucher atomic: voucher còn 1 lượt, 2 request đồng thời → chỉ 1 đơn dùng được; nếu tạo đơn lỗi giữa chừng thì cả tồn kho và lượt voucher đều được hoàn lại nguyên trạng.
- Test luật đơn cá nhân hóa: chặn COD, chặn khách tự hủy khi ở `CRAFTING`.

**Definition of Done:** Toàn bộ unit/integration/concurrency test pass, không còn đường code nào tin tổng tiền từ frontend.

---

### Phase 2: Tài khoản, phiên đăng nhập & siết phân quyền toàn bộ API

**Mục tiêu:** Hoàn thiện vòng đời tài khoản an toàn (xác minh email, quên/đổi mật khẩu, refresh/revoke session, brute-force protection) và đóng toàn bộ lỗ hổng phân quyền/CORS hiện có trong codebase.

**Files trọng tâm:**
- `packages/shared-types/src/commerce.ts`
- `apps/api/src/main.ts`
- `apps/api/src/modules/auth/user.schema.ts`
- `apps/api/src/modules/auth/auth.controller.ts`
- `apps/api/src/modules/auth/auth.service.ts`
- `apps/api/src/modules/auth/users.repository.ts`
- `apps/api/src/modules/nosql-lab/nosql-lab.controller.ts`
- `apps/api/src/modules/activity-logs/activity-logs.controller.ts`
- `apps/api/src/modules/products/products.controller.ts`
- `apps/api/src/modules/reviews/reviews.controller.ts`
- `apps/web/src/features/commerce/storefront-session.ts`
- `apps/web/src/app/(shop)/account/page.tsx`
- `apps/admin/src/features/admin-session.ts`

**Công việc chi tiết:**
1. **Xác minh email & quên/đổi mật khẩu:**
   - Mở rộng `User` schema: `emailVerified: boolean`, `emailVerificationTokenHash`, `emailVerificationExpiresAt`, `passwordResetTokenHash`, `passwordResetExpiresAt`, `tokenVersion: number` (để revoke toàn bộ session khi đổi/reset mật khẩu).
   - Thêm endpoints trong `AuthController`:
     - `POST /auth/verify-email` và `POST /auth/resend-verification`
     - `POST /auth/forgot-password` (luôn trả response chung tránh lộ email tồn tại hay không)
     - `POST /auth/reset-password` (token một lần, hết hạn 15–30 phút, tăng `tokenVersion`)
     - `POST /auth/change-password` (yêu cầu đăng nhập + mật khẩu cũ, tăng `tokenVersion`)
   - Lưu token dạng hash SHA-256 trong DB, không lưu plaintext.
   - Quy định rõ: tài khoản chưa xác minh email không được đặt đơn hoặc bị nhắc xác minh rõ trên UI (kèm nút gửi lại mã).
2. **Làm mới phiên đăng nhập (Refresh Token Rotation) & Đăng xuất:**
   - Thêm `POST /auth/refresh` và `POST /auth/logout` (và `POST /auth/logout-all`).
   - Lưu refresh token session (hash + `jti` + `expiresAt` + `revokedAt`) trong MongoDB/Redis; triển khai rotation (mỗi lần refresh thu hồi token cũ, phát cặp token mới; phát hiện reuse thì thu hồi toàn bộ phiên của user).
   - Cập nhật `verifyAccessToken` kiểm tra thêm `tokenVersion` hoặc trạng thái `blocked` của user.
   - Cập nhật `apps/web` và `apps/admin` tự động gọi `/auth/refresh` khi nhận `401` do access token hết hạn.
3. **Giới hạn lượt thử đăng nhập & Rate Limiting:**
   - Triển khai rate limit dựa trên Redis (fallback in-memory khi dev/test):
     - `POST /auth/login`: giới hạn theo `(IP, email)` (ví dụ tối đa 5 lần sai / 15 phút → trả `429 Too Many Requests` kèm `Retry-After`).
     - `POST /auth/forgot-password`, `POST /auth/register`, `POST /auth/resend-verification`: rate limit chống spam.
     - Rate limit chung cho toàn bộ API.
4. **Kiểm toán & khóa phân quyền toàn bộ API + Bảo mật HTTP:**
   - **`apps/api/src/main.ts`:**
     - Thay `cors({ origin: true, credentials: true })` bằng whitelist đọc từ biến môi trường `CORS_ALLOWED_ORIGINS` (VD: shop URL + admin URL).
     - Bổ sung security headers (tương đương `helmet`: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security` khi production).
   - **`nosql-lab.controller.ts`:**
     - Khóa `GET /nosql-lab/overview`, `GET /nosql-lab/dashboard`, `POST /nosql-lab/leaderboard/bump` bằng quyền `admin` (hoặc tắt module khi `ENABLE_NOSQL_LAB !== 'true'` trên production).
     - `POST /nosql-lab/flash-sale/claim`, `GET/POST /nosql-lab/wishlist`: lấy `actorId` từ JWT đã xác thực thay vì tin body/query client gửi.
     - `GET /nosql-lab/orders/track/:orderCode`: yêu cầu khớp thêm **4 số cuối SĐT hoặc email người đặt** và **che thông tin nhạy cảm** (địa chỉ chi tiết, SĐT đầy đủ) khi tra cứu không đăng nhập.
   - **`activity-logs.controller.ts`:**
     - `GET /activity`: bắt buộc quyền `admin` hoặc chỉ được đọc đúng `actorId === claims.sub`.
     - `POST /activity`: nếu có token thì gán `actorId = claims.sub`, tránh giả mạo.
   - Rà soát toàn bộ controller (`orders`, `products`, `categories`, `vouchers`, `reviews`, `carts`, `auth`) đảm bảo không endpoint admin nào bỏ sót guard phân quyền.

**Test bắt buộc:**
- Test bảng ma trận phân quyền (anonymous / `customer` / `artisan` / `admin`) cho mọi endpoint admin và nhạy cảm (`401`/`403`).
- Test refresh token rotation, reuse detection, logout, đổi mật khẩu làm vô hiệu hóa token cũ.
- Test brute-force login trả `429` sau ngưỡng cấu hình.
- Test xác minh email & reset mật khẩu (hợp lệ, hết hạn, dùng lại lần 2 bị từ chối).

**Definition of Done:** Toàn bộ endpoint nhạy cảm đều có test phân quyền tự động; CORS được khóa whitelist; vòng đời auth đầy đủ trên cả API, Web và Admin.

---

### Phase 3: VNPAY trọn luồng (HTTPS), hết hạn đơn & đối soát

**Mục tiêu:** Chạy trọn vẹn VNPAY Sandbox (và sẵn sàng Production qua cấu hình env), xử lý chuẩn IPN/ReturnURL, thông báo lặp, đơn hết hạn không thanh toán và công cụ đối soát đơn `PENDING`.

**Files trọng tâm:**
- `apps/api/src/modules/orders/vnpay.service.ts`
- `apps/api/src/modules/orders/vnpay.service.spec.ts`
- `apps/api/src/modules/orders/orders.controller.ts`
- `apps/api/src/modules/orders/orders.service.ts`
- `apps/api/src/modules/orders/orders.repository.ts`
- `apps/api/src/modules/orders/order.schema.ts`
- `apps/web/src/app/(shop)/orders/vnpay-return/page.tsx` (tạo mới)
- `apps/admin/src/features/orders/admin-orders-manager.tsx`

**Công việc chi tiết:**
1. **Cấu hình linh hoạt Sandbox / Production & HTTPS:**
   - Thêm biến env: `VNPAY_API_URL` (mặc định sandbox `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html`), `VNPAY_QUERY_URL` (endpoint `querydr` đối soát), `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_RETURN_URL`, `VNPAY_ENV` (`sandbox` | `production`).
   - Trên `production`, bắt buộc `VNPAY_RETURN_URL` là `https://`.
   - Lưu đầy đủ `paymentExpiresAt` (mặc định `createdAt + 15 phút`), `paymentBankCode`, `paymentPayDate`, `paymentResponseCode`, `paymentEvents` (audit mọi lần IPN gọi về).
2. **Xử lý Return URL vs IPN chuẩn VNPAY:**
   - **IPN (`GET /api/v1/orders/vnpay/ipn`)** là nguồn sự thật cập nhật trạng thái đơn:
     - Xác thực chữ ký HMAC-SHA512 (`97` nếu sai).
     - Kiểm tra đơn tồn tại (`01`), khớp số tiền `vnp_Amount === totalVnd * 100` (`04`).
     - Xử lý **idempotent / thông báo lặp**: nếu đơn đã ở trạng thái `PAID` hoặc đã kết thúc → trả `RspCode: '02'` (`Order already confirmed`), không cộng/trừ lại.
     - Nếu thanh toán thành công (`vnp_ResponseCode === '00' && vnp_TransactionStatus === '00'`) → cập nhật `paymentStatus = 'PAID'`, chuyển đơn sang `CONFIRMED`, ghi `statusHistory`.
     - Nếu thanh toán thất bại / khách hủy trên cổng VNPAY → cập nhật `paymentStatus = 'FAILED'`, hủy đơn và **hoàn kho + nhả voucher một lần duy nhất**.
   - **Return URL trên Web (`/orders/vnpay-return`):**
     - Chỉ dùng để xác thực chữ ký hiển thị kết quả tạm thời cho khách (`GET /api/v1/orders/vnpay/verify-return`), đồng thời poll/đọc trạng thái đơn thực từ API (không tin query string trình duyệt để tự đánh dấu đã trả tiền).
     - Hỗ trợ nút **"Thanh toán lại"** nếu đơn VNPAY thất bại/chưa hết hạn hoặc tạo đơn mới thuận tiện.
3. **Tự động hủy đơn VNPAY hết hạn (Expiry Job):**
   - Viết scheduled worker/job chạy định kỳ mỗi 1–2 phút (có distributed lock qua Redis để tránh chạy trùng nhiều instance) quét các đơn `paymentMethod === 'VNPAY_QR'`, `status === 'PENDING'`, `paymentStatus === 'PENDING'`, `paymentExpiresAt < now`.
   - Trước khi hủy, gọi **đối soát (`querydr`)** với VNPAY (nếu cấu hình `VNPAY_QUERY_URL`) để tránh hủy nhầm đơn khách vừa trả thành công nhưng IPN bị trễ/rớt mạng.
   - Nếu chắc chắn chưa thanh toán → đánh dấu `paymentStatus = 'EXPIRED'`, chuyển đơn sang `CANCELLED`, hoàn kho & nhả voucher atomic.
4. **Màn hình đối soát cho Admin:**
   - Thêm endpoint `POST /api/v1/orders/:codeOrId/reconcile-payment` (chỉ `admin`) gọi `querydr` kiểm tra giao dịch VNPAY cho các đơn treo `PENDING`, cập nhật trạng thái tương ứng và ghi log.

**Test bắt buộc:**
- Unit & integration tests đầy đủ 6 kịch bản VNPAY: thành công (`00`), thất bại (`24`/`51`), sai chữ ký (`97`), sai số tiền (`04`), không tìm thấy đơn (`01`), IPN lặp lại (`02`).
- Test job hết hạn: đơn quá hạn tự hủy + hoàn kho đúng 1 lần; đơn trả tiền thành công ngay sát giờ không bị hủy nhầm.

**Definition of Done:**
- `CODE_AND_AUTO_TESTS_PASSED`: Toàn bộ 6 kịch bản VNPAY IPN, Return URL verify, job hết hạn và API đối soát `querydr` (mocked) đều pass cả unit test lẫn `test:e2e`.
- `STAGING_AND_EXTERNAL_VERIFIED`: Chỉ đánh dấu đạt sau khi chạy trọn luồng trên VNPAY Sandbox qua HTTPS staging thật (thành công, thất bại, hết hạn, IPN lặp, đối soát). Nếu chưa có tài khoản VNPAY Sandbox / HTTPS staging thì ghi `PENDING_EXTERNAL_ENV`.

---

### Phase 4: Giao hàng, phí ship theo địa chỉ & tách trạng thái COD

**Mục tiêu:** Nâng cấp quy trình giao vận sát thực tế shop bán hàng: chọn đơn vị vận chuyển, tính phí ship theo khu vực địa chỉ, ngày giao dự kiến, xử lý giao thất bại/giao lại/hoàn hàng, và **tách bạch trạng thái giao hàng khỏi trạng thái thu tiền COD**.

**Files trọng tâm:**
- `packages/shared-types/src/commerce.ts`
- `apps/api/src/modules/orders/order.schema.ts`
- `apps/api/src/modules/orders/orders.service.ts`
- `apps/api/src/modules/orders/orders.controller.ts`
- `apps/api/src/modules/orders/orders.repository.ts`
- `apps/api/src/modules/shipping/` (tạo module mới: `shipping.module.ts`, `shipping.service.ts`, `shipping.controller.ts`)
- `apps/web/src/features/commerce/customer-commerce-hub.tsx`
- `apps/web/src/app/(shop)/orders/track/page.tsx`
- `apps/admin/src/features/orders/admin-orders-manager.tsx`

**Công việc chi tiết:**
1. **Tách trạng thái vận chuyển & trạng thái thanh toán COD:**
   - Mở rộng `OrderStatusSchema` / thêm trường riêng trên `Order`:
     - `shipping`: `{ carrierCode, carrierName, serviceName, trackingNumber, estimatedDeliveryDate, deliveryAttempts, lastDeliveryFailureReason, deliveredAt, returnedAt }`.
     - `codStatus`: `'NOT_APPLICABLE' | 'PENDING_COLLECTION' | 'COLLECTED_BY_CARRIER' | 'REMITTED_TO_SHOP' | 'FAILED'` (cùng `codCollectedAt`, `codRemittedAt`, `codAmountVnd`).
   - **Quy tắc quan trọng:**
     - Chuyển đơn sang `DELIVERED` (đã giao khách) **không tự động** đánh dấu tiền đã về shop; với COD chỉ chuyển `codStatus` từ `PENDING_COLLECTION` → `COLLECTED_BY_CARRIER` → `REMITTED_TO_SHOP` (admin xác nhận đối soát tiền thu hộ).
     - Xử lý giao thất bại: `SHIPPING` → `DELIVERY_FAILED` (ghi lý do + tăng `deliveryAttempts`) → cho phép chuyển `SHIPPING` (giao lại) hoặc `RETURNED` (hoàn hàng về kho).
     - Khi đơn chuyển `RETURNED` và shop xác nhận **đã nhập lại hàng về kho** → hoàn tồn kho (có cờ `inventoryRestored` chống hoàn 2 lần; riêng đồ `customOptions` cho admin chọn không cộng lại kho bán mới).
2. **Module tính phí ship theo địa chỉ & đơn vị vận chuyển (`ShippingModule`):**
   - Tạo endpoint `POST /api/v1/shipping/quote` nhận `{ city, district, items, subtotalVnd, carrierCode? }` trả về danh sách gói vận chuyển (VD: Nội thành TP.HCM/HN, Liên tỉnh gần, Liên tỉnh xa, Giao nhanh/Tiêu chuẩn), **phí ship tính bằng công thức vùng** + **ngày giao dự kiến** (cộng thêm `leadTimeDays` nếu đơn có sản phẩm handmade/cá nhân hóa cần đan).
   - Giữ quy tắc miễn phí vận chuyển (nếu áp dụng) ở đúng một nơi duy nhất là `ShippingService`, cả `CartsService` và `OrdersService` đều gọi qua `ShippingService` (không trùng công thức).
3. **Cập nhật UI Web & Admin:**
   - Web Checkout: khi khách chọn/nhập địa chỉ, gọi `/shipping/quote` để hiện đơn vị vận chuyển, phí ship thực tế và ngày giao dự kiến trước khi đặt.
   - Admin Orders: bổ sung nhập đơn vị vận chuyển, mã vận đơn, cập nhật giao thất bại/giao lại/hoàn hàng, và nút xác nhận **"Đã thu/đối soát COD"** tách riêng khỏi nút **"Đã giao hàng"**.

**Test bắt buộc:**
- Unit test tính phí ship theo tỉnh/thành + miễn phí ship + cộng ngày dự kiến cho hàng cá nhân hóa.
- Integration test luồng `SHIPPING` → `DELIVERY_FAILED` → `SHIPPING` (giao lại) → `DELIVERED` và luồng `DELIVERY_FAILED` → `RETURNED` (nhập lại kho).
- Test tách COD: đơn `DELIVERED` nhưng `codStatus` chưa `REMITTED_TO_SHOP` vẫn hiển thị đúng công nợ COD, không báo sai doanh thu đã thu.

**Definition of Done:** Phí ship đồng nhất từ báo giá đến đơn đã tạo; quản lý đủ vòng đời giao hàng thất bại/hoàn hàng và đối soát COD tách biệt.

---

## P1 — ĐỂ KHÁCH HÀNG VÀ SHOP SỬ DỤNG THUẬN TIỆN

### Phase 5: Hệ thống Email tự động (Transactional Email)

**Mục tiêu:** Xây dựng module gửi email tin cậy (có retry & log trạng thái gửi) cho các sự kiện quan trọng của tài khoản và đơn hàng.

**Files trọng tâm:**
- `apps/api/src/modules/notifications/` (tạo mới: `notifications.module.ts`, `email.service.ts`, `email-templates.ts`, `email-log.schema.ts`)
- `apps/api/src/config/environment.ts`
- `apps/api/src/modules/auth/auth.service.ts`
- `apps/api/src/modules/orders/orders.service.ts`

**Công việc chi tiết:**
1. **Provider & Abstraction:**
   - Tạo `EmailTransportPort` hỗ trợ provider thật qua SMTP (`nodemailer`) hoặc HTTP API (Resend/SendGrid/SES — cấu hình qua env `EMAIL_PROVIDER`, `SMTP_HOST/PORT/USER/PASS` hoặc `RESEND_API_KEY`, `EMAIL_FROM`).
   - Ở môi trường `dev`/`test`, dùng `Console/InMemoryEmailTransport` để kiểm thử tự động không bắn email thật.
2. **5 loại email cốt lõi (template tiếng Việt, thương hiệu Mây & Len, responsive):**
   - Xác minh tài khoản (`verify-email`)
   - Đặt lại mật khẩu (`reset-password`)
   - Xác nhận đặt hàng thành công (liệt kê sản phẩm, tùy chọn cá nhân hóa, phí ship, voucher, tổng tiền, mã đơn, link theo dõi)
   - Xác nhận thanh toán VNPAY thành công / thông báo đơn hết hạn
   - Cập nhật trạng thái giao hàng (`CRAFTING` kèm tên thợ & ảnh tiến độ nếu có, `SHIPPING` kèm mã vận đơn & đơn vị vận chuyển, `DELIVERED`, `DELIVERY_FAILED`, cập nhật yêu cầu đổi trả/hoàn tiền)
3. **Độ tin cậy (Non-blocking + Outbox/Retry):**
   - Gửi email bất đồng bộ (lưu bản ghi `email_logs` trạng thái `PENDING | SENT | FAILED`, retry 3 lần với backoff) — **lỗi gửi email tuyệt đối không làm fail giao dịch đặt hàng**.

**Test bắt buộc:**
- Unit test render đủ 5 template (không lỗi HTML injection / escape tên khách, tên thêu).
- Integration test xác nhận các sự kiện auth/order đẩy đúng email vào transport và ghi log; khi transport lỗi thì đặt hàng vẫn thành công và log ghi `FAILED` để retry.

**Definition of Done:** Toàn bộ 5 luồng email hoạt động, có log theo dõi và test tự động.

---

### Phase 6: Checkout rõ ràng & Quy trình Sau bán (Hủy / Đổi trả / Hoàn tiền)

**Mục tiêu:** Nâng cấp trải nghiệm checkout minh bạch trước khi đặt và hoàn thiện quy trình hậu mãi có lý do, bằng chứng và lịch sử thao tác cho cả khách lẫn admin.

**Files trọng tâm:**
- `packages/shared-types/src/commerce.ts`
- `apps/api/src/modules/returns/` (tạo mới: `returns.module.ts`, `return-request.schema.ts`, `returns.controller.ts`, `returns.service.ts`)
- `apps/web/src/features/commerce/customer-commerce-hub.tsx`
- `apps/web/src/app/(shop)/account/page.tsx`
- `apps/admin/src/app/returns/page.tsx` (tạo mới) hoặc tab trong `apps/admin/src/features/orders/admin-orders-manager.tsx`

**Công việc chi tiết:**
1. **Checkout rõ ràng trên `apps/web`:**
   - Thêm bước/khối **Rà soát đơn hàng trước khi đặt** hiển thị tường minh:
     - Danh sách sản phẩm + SKU + lô nhuộm (`dyeLot`) + chi tiết cá nhân hóa (`engravedName`, màu chỉ, màu váy, ghi chú).
     - Địa chỉ nhận hàng đầy đủ + nút chọn nhanh từ sổ địa chỉ hoặc chỉnh sửa.
     - Bảng tính tiền từ API (`/orders/preview` hoặc `/shipping/quote` + `/vouchers/validate`): Tạm tính, Giảm giá voucher (kèm mã & điều kiện), Phí giao hàng (kèm đơn vị vận chuyển & ngày dự kiến), **Tổng thanh toán cuối cùng**.
     - Cảnh báo rõ ràng với sản phẩm cá nhân hóa (yêu cầu VNPAY, không hủy khi thợ đang làm) và cảnh báo nếu mua nhiều cuộn len cùng màu khác lô nhuộm (nếu phát hiện).
   - (Tùy chọn nâng cao P1): Hỗ trợ **Guest Checkout** (đặt hàng bằng email + SĐT không cần đăng ký trước, kèm tra cứu đơn bằng mã đơn + SĐT).
2. **Quy trình Sau bán (`ReturnsModule`):**
   - Hỗ trợ 3 loại yêu cầu: `CANCEL_REQUEST`, `RETURN_EXCHANGE`, `REFUND_ONLY`.
   - Quy tắc theo trạng thái đơn:
     - `PENDING` / `CONFIRMED` (chưa `CRAFTING`): khách hủy trực tiếp (nếu đã trả VNPAY → tự tạo yêu cầu hoàn tiền trạng thái `PENDING_REFUND`).
     - `DELIVERED` / `COMPLETED` trong vòng 7 ngày: khách được gửi yêu cầu đổi trả/hoàn tiền kèm **lý do, số lượng, ảnh chụp sản phẩm**. Riêng item có `customOptions` chỉ cho chọn lý do lỗi từ shop/hư hại vận chuyển.
   - Luồng xử lý Admin:
     - Màn hình danh sách yêu cầu sau bán: duyệt (`APPROVED`), từ chối (`REJECTED` bắt buộc nhập lý do), xác nhận đã nhận hàng hoàn (`ITEM_RECEIVED` + tùy chọn nhập lại tồn kho), xác nhận đã hoàn tiền (`REFUNDED` kèm mã tham chiếu giao dịch hoàn tiền & số tiền).
     - Lưu **lịch sử thao tác (`auditTrail`)** đầy đủ: ai duyệt, lúc nào, lý do, trạng thái trước → sau.

**Test bắt buộc:**
- API tests: tạo yêu cầu sai trạng thái/quá hạn 7 ngày bị chặn; chặn gửi trùng yêu cầu đang mở; luồng admin duyệt → nhận hàng hoàn → hoàn tiền cập nhật đúng lịch sử và tồn kho.
- Frontend tests (`vitest` + Testing Library): Checkout hiển thị đúng tổng tiền cuối cùng gồm phí ship & voucher; form yêu cầu đổi trả hoạt động đúng.

**Definition of Done:** Khách thấy rõ mọi khoản tiền & chi tiết trước khi bấm đặt; quy trình hủy/đổi trả/hoàn tiền khép kín có audit log.

---

### Phase 7: Quản lý kho, sản phẩm, tải ảnh an toàn & Trang Chăm sóc khách hàng

**Mục tiêu:** Tối ưu quản trị sản phẩm/tồn kho/biến thể, thay lưu ảnh base64 sang upload có kiểm tra an toàn (Object Storage/CDN), và hoàn thiện các trang CSKH + pháp lý bán hàng tại Việt Nam.

**Files trọng tâm:**
- `apps/api/src/modules/uploads/` (tạo mới: `uploads.module.ts`, `uploads.controller.ts`, `uploads.service.ts`)
- `apps/api/src/modules/products/products.service.ts`
- `apps/api/src/modules/products/product.schema.ts`
- `apps/api/src/modules/support/` (tạo mới: `support-ticket.schema.ts`, `support.controller.ts`, `support.service.ts`)
- `apps/admin/src/features/products/product-form.tsx`
- `apps/admin/src/features/products/admin-products-table.tsx`
- `apps/web/src/app/(shop)/contact/page.tsx`, `faq/page.tsx`, `policies/shipping/page.tsx`, `policies/returns/page.tsx`, `policies/privacy/page.tsx` (tạo mới)
- `apps/web/src/app/sitemap.ts`, `apps/web/src/app/robots.ts` (tạo mới)

**Công việc chi tiết:**
1. **Kiểm tra & lưu trữ ảnh an toàn (`UploadsModule`):**
   - Hỗ trợ upload ảnh sản phẩm, ảnh biến thể, ảnh đánh giá, ảnh tiến độ thợ, ảnh đổi trả qua `POST /api/v1/uploads/images`.
   - **Validation chặt trước khi lưu:** kiểm tra **magic bytes** (chỉ cho JPEG/PNG/WebP, không tin mỗi phần mở rộng hay `Content-Type`), giới hạn dung lượng (VD `<= 5MB`), giới hạn kích thước ảnh, xóa EXIF/re-encode (dùng `sharp` nếu có) để tránh file độc hại.
   - Abstraction `StoragePort`: hỗ trợ S3-compatible (Cloudflare R2 / AWS S3 / MinIO) + CDN URL trên production, và local disk tĩnh có bảo vệ path traversal khi dev.
   - Hạ giới hạn JSON body parser ở `apps/api/src/main.ts` về mức an toàn (VD `256kb`) sau khi không còn truyền ảnh base64 qua JSON.
2. **Quản lý kho & sản phẩm trên Admin:**
   - Thêm `lowStockThreshold` (mặc định 5) trên sản phẩm/biến thể; dashboard & bảng sản phẩm có bộ lọc **"Sắp hết hàng"** và **"Hết hàng"**.
   - Hỗ trợ trạng thái `active | draft | archived | discontinued`; sản phẩm ngừng bán tự ẩn khỏi catalog/tìm kiếm nhưng **vẫn giữ snapshot cho đơn hàng cũ**.
   - Nâng cấp `product-form.tsx`: quản lý gallery nhiều ảnh (kéo thả/chọn ảnh đại diện), chỉnh sửa biến thể (SKU, màu, kích thước, `dyeLot`, giá, tồn kho) theo bảng trực quan, kiểm tra trùng SKU ngay trên form và API.
3. **Trang Chăm sóc khách hàng, Pháp lý & SEO cơ bản (`apps/web`):**
   - Tạo đầy đủ các trang và gắn link vào Footer:
     - `/contact`: thông tin shop + form gửi liên hệ/khiếu nại (lưu vào `SupportModule`, gửi email xác nhận, có màn hình Admin xử lý & đổi trạng thái).
     - `/faq`: câu hỏi thường gặp (chọn len, lô nhuộm, thời gian móc đồ handmade, hướng dẫn bảo quản, thanh toán, đổi trả).
     - `/policies/shipping`: chính sách giao hàng, thời gian làm đồ thủ công, phí ship & COD.
     - `/policies/returns`: chính sách hủy, đổi trả & hoàn tiền (nêu rõ quy định với hàng cá nhân hóa).
     - `/policies/privacy`: chính sách bảo mật dữ liệu cá nhân & điều khoản sử dụng.
   - Bổ sung `generateMetadata` động cho `/products/[slug]`, cùng `sitemap.ts` và `robots.ts`.

**Test bắt buộc:**
- Test upload: chấp nhận JPEG/PNG/WebP hợp lệ; từ chối SVG, file giả đuôi `.jpg` nhưng sai magic bytes, file vượt quá kích thước.
- Test ẩn sản phẩm `discontinued`/`archived` khỏi catalog/search nhưng vẫn xem được đơn hàng cũ chứa sản phẩm đó.
- Test form liên hệ/khiếu nại có rate limit và hiển thị trong Admin.

**Definition of Done:** Quản trị sản phẩm/tồn kho/ảnh mượt và an toàn; storefront có đủ trang CSKH, chính sách và SEO cơ bản.

---

## P2 — KHI ĐÃ VẬN HÀNH ỔN ĐỊNH

### Phase 8: Tích hợp API đơn vị vận chuyển (GHN) & Webhook tự động

**Mục tiêu:** Tự động hóa lấy phí ship, tạo vận đơn và cập nhật hành trình giao hàng qua webhook của Giao Hàng Nhanh (GHN), vẫn giữ khả năng vận hành thủ công (fallback) nếu hãng lỗi.

**Files trọng tâm:**
- `apps/api/src/modules/shipping/carriers/carrier.port.ts` (tạo mới)
- `apps/api/src/modules/shipping/carriers/ghn.adapter.ts` (tạo mới)
- `apps/api/src/modules/shipping/shipping-webhook.controller.ts` (tạo mới)
- `apps/api/src/modules/shipping/shipping.service.ts`
- `apps/admin/src/features/orders/admin-orders-manager.tsx`

**Công việc chi tiết:**
1. **Adapter Pattern cho hãng vận chuyển (`CarrierPort`):**
   - Định nghĩa interface chung: `quoteFee()`, `createShipment()`, `cancelShipment()`, `getTracking()`, `verifyWebhook()`.
   - Cài đặt `ManualCarrierAdapter` (chạy mặc định khi chưa cấu hình API hãng) và `GhnCarrierAdapter` (tích hợp GHN API v2: địa giới hành chính tỉnh/quận/phường, tính phí + leadtime, tạo vận đơn lấy `order_code`, hủy vận đơn).
   - Cache danh mục Tỉnh/Quận/Phường của GHN trong Redis (TTL 24h) để tránh gọi lặp.
2. **Tạo vận đơn từ Admin:**
   - Khi đơn ở trạng thái `PACKAGING`, Admin bấm **"Tạo vận đơn GHN"** (`POST /api/v1/orders/:codeOrId/shipment`) → API tạo vận đơn GHN, lưu `trackingNumber`, `carrierCode: 'GHN'`, `estimatedDeliveryDate`, và chuyển đơn sang `SHIPPING`.
   - Hỗ trợ nút **In phiếu giao hàng / nhãn đơn**.
3. **Webhook cập nhật hành trình tự động:**
   - Endpoint `POST /api/v1/shipping/webhooks/ghn`:
     - Xác thực token/chữ ký webhook theo cấu hình.
     - Lưu event idempotent (chống xử lý trùng khi GHN gửi lại webhook).
     - Ánh xạ trạng thái GHN → trạng thái Mây & Len:
       - `picking` / `picked` / `storing` / `transporting` / `delivering` → cập nhật log hành trình trên `SHIPPING`.
       - `delivery_fail` → `DELIVERY_FAILED` + gửi email thông báo khách.
       - `delivered` → `DELIVERED` (nếu COD → cập nhật `codStatus = 'COLLECTED_BY_CARRIER'`).
       - `return` / `returned` → `RETURNED` + thông báo admin kiểm tra nhập kho.

**Test bắt buộc:**
- Unit test mock GHN API cho `quoteFee`, `createShipment`, fallback sang `ManualCarrierAdapter` khi GHN timeout/5xx.
- Integration test webhook GHN (đúng token, sai token `401`, webhook lặp lại idempotent, ánh xạ đúng mọi trạng thái).

**Definition of Done:**
- `CODE_AND_AUTO_TESTS_PASSED`: Bật/tắt GHN linh hoạt qua env; `GhnCarrierAdapter`, fallback `ManualCarrierAdapter`, tạo vận đơn và webhook GHN pass đầy đủ unit test & API `test:e2e` với mock.
- `STAGING_AND_EXTERNAL_VERIFIED`: Chỉ đánh dấu đạt khi đã chạy thử tạo vận đơn & nhận callback thực tế với tài khoản GHN Sandbox/Production. Nếu chưa có GHN token/shopId thì ghi `PENDING_EXTERNAL_ENV`.

---

### Phase 9: Vận hành hệ thống, Giám sát, Sao lưu & Release Gate

**Mục tiêu:** Chuẩn hóa vận hành production bền vững: HTTPS, quản lý bí mật, sao lưu & diễn tập khôi phục, logging có mã đơn (`orderCode` / `requestId`), theo dõi lỗi, cảnh báo và CI/CD kiểm thử trước mọi lần triển khai.

**Files trọng tâm:**
- `apps/api/src/common/logging/` (tạo mới: structured logger + `requestId` + `orderCode` context)
- `apps/api/src/health/health.controller.ts`
- `database-scripts/backup/` (nâng cấp script backup + thêm script `restore-verify.sh`)
- `.github/workflows/ci.yml` (tạo mới nếu chưa có)
- `docs/RUNBOOK_PRODUCTION.md` (tạo mới)
- `.env.example` & `render.yaml`

**Công việc chi tiết:**
1. **Structured Logging & Error Tracking:**
   - Gắn middleware sinh `x-request-id` cho mọi request; toàn bộ log định dạng JSON kèm `requestId`, `userId`, `orderCode` (nếu có), `method`, `path`, `statusCode`, `durationMs`; **mask toàn bộ dữ liệu nhạy cảm** (`password`, `authorization`, `vnp_SecureHash`, token).
   - Tích hợp hook gửi lỗi 5xx/unhandled exception sang Sentry (bật qua `SENTRY_DSN` trên `apps/api`, `apps/web`, `apps/admin`).
2. **Health Check & Cảnh báo:**
   - Tách `/api/v1/health/live` (liveness) và `/api/v1/health/ready` (kiểm tra MongoDB + Redis; cho phép cấu hình Cassandra/Neo4j là `optional` trên production nếu chỉ vận hành lõi MongoDB + Redis).
   - Định nghĩa cảnh báo cho: tỷ lệ lỗi 5xx tăng, IPN VNPAY lỗi, job hết hạn đơn không chạy, email thất bại liên tục, đĩa/RAM cao.
3. **Sao lưu & Diễn tập khôi phục dữ liệu:**
   - Viết script backup tự động `mongodump` có nén + mã hóa + xoay vòng lưu trữ (7 ngày / 4 tuần) lên Object Storage tách biệt server chính.
   - Viết script `database-scripts/backup/restore-verify.sh` khôi phục bản backup gần nhất vào database tạm và kiểm tra số lượng collection cốt lõi (`san_pham`, `don_hang`, `nguoi_dung`, `ma_giam_gia`) — đảm bảo backup thực sự khôi phục được.
4. **CI/CD & Quản lý dependency:**
   - Thiết lập GitHub Actions chạy trên mọi PR và trước khi deploy:
     - `npm ci`
     - `npm run typecheck`
     - `npm run test` (unit + integration + concurrency + security RBAC)
     - `npm run build`
     - `npm audit --audit-level=high`
   - Viết `docs/RUNBOOK_PRODUCTION.md`: checklist bật HTTPS, xoay vòng secret (`JWT_SECRET`, `VNPAY_HASH_SECRET`, SMTP, GHN), kiểm tra VNPAY Sandbox trước khi chuyển Production, và quy trình rollback khi deploy lỗi.

**Definition of Done:**
- `CODE_AND_AUTO_TESTS_PASSED`: CI workflow, structured logging (`requestId`/`orderCode`), health live/ready, script backup + `restore-verify.sh`, `docs/RUNBOOK_PRODUCTION.md`, và toàn bộ `typecheck` / `test` / `test:e2e` / `build` pass.
- `STAGING_AND_EXTERNAL_VERIFIED`: Đã chạy thử `restore-verify.sh` trên MongoDB thật, kiểm chứng bật HTTPS + Sentry + khóa secret mặc định trên môi trường staging. Nếu chưa có hạ tầng staging/Docker thì ghi rõ `PENDING_EXTERNAL_ENV`.

---

## Phụ lục: Prompt mẫu để giao việc cho Codex

### Cách 1: Giao Codex chạy một mạch toàn bộ từ Phase 0 đến Phase 9

```text
Đọc toàn bộ kế hoạch tại `docs/superpowers/plans/2026-12-06-production-readiness-plan.md` và triển khai hoàn chỉnh **từ Phase 0 đến hết Phase 9 theo đúng thứ tự** (Preflight → P0 → P1 → P2).

Kiểm tra trước khi bắt đầu (Phase 0):
- Trước Phase 1, kiểm tra Git (có `.git` hay không), MongoDB replica set trong `compose.yaml`, môi trường chạy API e2e trên DB test riêng (`handmade_test`), và quyền truy cập/biến môi trường của các dịch vụ ngoài (VNPAY Sandbox + HTTPS staging, SMTP/Resend, S3/R2, GHN, Sentry).
- Ghi rõ bảng điều kiện nào đã có / chưa có vào `docs/PROGRESS_PRODUCTION_PLAN.md`.
- Nếu thư mục chưa có `.git`, khởi tạo git cục bộ (`git init` + commit baseline) trước khi vào Phase 1 để theo dõi từng Phase rõ ràng (tuyệt đối không `git push`); nếu không thể dùng git thì chỉ ghi nhật ký file thay đổi vào `docs/PROGRESS_PRODUCTION_PLAN.md` và không bịa commit hash.
- Cập nhật `compose.yaml` sang MongoDB single-node replica set (`--replSet rs0`) để kiểm chứng thực sự nhánh MongoDB transaction ở Phase 1 (không chỉ dựa vào compensation fallback).

Nguyên tắc thực thi bắt buộc:
1. Tuân thủ nghiêm mục "0. Quy ước & Nguyên tắc bắt buộc cho Codex" trong file plan. Không bỏ sót yêu cầu, không để TODO/stub cho logic production.
2. Làm tuần tự từng Phase một (Phase 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9). Không chuyển sang Phase tiếp theo khi Phase hiện tại chưa pass đầy đủ kiểm chứng tự động.
3. Với mỗi Phase:
   - Cập nhật contract & Zod schema tại `packages/shared-types` trước, sau đó triển khai đồng bộ `apps/api`, `apps/web`, `apps/admin` (và scripts/CI/docs nếu có).
   - Viết đầy đủ các bài test bắt buộc của Phase (unit, integration, concurrency tranh mua sản phẩm còn 1 chiếc trên DB test riêng, idempotency, ma trận phân quyền RBAC, VNPAY IPN/hết hạn, shipping/COD, email, đổi trả, upload magic-bytes, GHN webhook).
   - Chạy đầy đủ các lệnh kiểm chứng sau mỗi Phase:
     - `npm run typecheck`
     - `npm run test`
     - `npm run test:e2e -w @handmade/api` (ở mọi Phase có thay đổi API/DB/luồng dữ liệu, chạy trên DB test riêng)
     - `npm run build`
     Nếu có lỗi, tự sửa cho đến khi pass 100%.
   - Cập nhật `docs/PROGRESS_PRODUCTION_PLAN.md` (và tạo 1 commit cục bộ `feat(phase-N): ...` nếu đã có Git).
4. **Trung thực nghiệm thu (bắt buộc):** Phân biệt rạch ròi giữa:
   - **Code & test tự động đã đạt (`CODE_AND_AUTO_TESTS_PASSED`)**
   - **Nghiệm thu thủ công trên dịch vụ ngoài / HTTPS staging đã đạt (`STAGING_AND_EXTERNAL_VERIFIED`)**
   Không đánh dấu một Phase là đã nghiệm thu tích hợp thực tế nếu thiếu tài khoản VNPAY Sandbox, HTTPS staging, SMTP thật, S3/R2 thật hoặc GHN thật — phải ghi rõ `PENDING_EXTERNAL_ENV` cùng bằng chứng còn thiếu.
5. Mọi biến môi trường mới phải được khai báo đầy đủ trong `.env.example` và `apps/api/src/config/environment.ts` kèm fallback an toàn cho dev/test; tuyệt đối không hardcode secret.

Cuối cùng, báo cáo có cấu trúc gồm:
- Bảng tổng kết Phase 0 → Phase 9 tách riêng 2 cột: `Code & Auto Tests` và `Staging / External Verification` (kèm commit hash nếu có Git).
- Kết quả thực tế của `npm run typecheck`, `npm run test`, `npm run test:e2e -w @handmade/api`, `npm run build`.
- Danh sách biến môi trường & điều kiện ngoài còn thiếu cần chuẩn bị khi chạy nghiệm thu HTTPS staging.
```

### Cách 2: Giao từng Phase riêng lẻ (nếu muốn review từng bước)

```text
Đọc kế hoạch tại `docs/superpowers/plans/2026-12-06-production-readiness-plan.md` và triển khai trọn vẹn **Phase 1**.
Yêu cầu:
1. Tuân thủ mục "0. Quy ước & Nguyên tắc bắt buộc cho Codex" trong file plan.
2. Cập nhật `packages/shared-types` trước, sau đó cập nhật `apps/api` và `apps/web`.
3. Viết đầy đủ các bài test bắt buộc của Phase 1 (bao gồm concurrency test tranh mua sản phẩm còn 1 chiếc, idempotency test, voucher atomic test, và luật đơn cá nhân hóa).
4. Chạy `npm run typecheck`, `npm run test`, `npm run build` và đảm bảo pass 100% trước khi báo cáo kết quả cùng danh sách file đã thay đổi.
```

Sau khi review và merge xong Phase 1, chỉ cần đổi **"Phase 1"** thành **"Phase 2"** → **"Phase 3"** → ... cho tới **Phase 9**.
