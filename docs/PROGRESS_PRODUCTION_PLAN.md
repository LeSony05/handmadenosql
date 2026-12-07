# Tiến độ triển khai Production Readiness

## Chuẩn bị HTTPS staging — 07/12/2026

Đã thêm Blueprint ba dịch vụ `render.staging.yaml` (API/Web/Admin) và hướng dẫn `docs/STAGING_DEPLOYMENT.md`. API dùng `/ready` làm health check, Web/Admin có `NEXT_PUBLIC_API_BASE_URL` nhập trước build; mọi secret là biến môi trường ngoài Git. **Chưa deploy**: repo không có Git remote, phiên GitHub CLI hết hiệu lực; chưa có tài khoản Render, MongoDB/Redis staging và các credential dịch vụ. Trạng thái nghiệm thu ngoài vẫn `PENDING_EXTERNAL_ENV`.

Nguồn yêu cầu: [kế hoạch 2026-12-06](superpowers/plans/2026-12-06-production-readiness-plan.md). Các trạng thái dưới đây phân biệt kết quả code/test tự động với nghiệm thu trên dịch vụ bên ngoài.

## Phase 0 — Preflight

| Điều kiện | Trạng thái | Bằng chứng / việc còn thiếu |
| --- | --- | --- |
| Git cục bộ | Đã có | Khởi tạo `.git`; commit baseline `17ae0e8`; không có remote/push. |
| MongoDB replica set một nút | Đã có | `compose.yaml` chạy `rs0`; `hello.isWritablePrimary=true`; giao dịch ghi thử rồi `abort` cho `abortedWriteCount=0`. |
| API e2e trên DB riêng | Đã có | Runner dùng `handmade_test`, từ chối DB trùng app DB và DB không có hậu tố `_test`; xóa riêng DB test trước mỗi run, chạy test files tuần tự; 9/9 e2e pass. |
| VNPAY Sandbox + HTTPS staging | Chưa có | Chưa cấu hình TMN code/hash secret; return URL đang trỏ localhost, chưa có staging HTTPS/IPN công khai. |
| SMTP hoặc Resend | Chưa có | Chưa cấu hình transport hoặc tài khoản gửi thật. |
| S3/R2 Object Storage | Chưa có | Chưa có endpoint/bucket/credentials. |
| GHN | Chưa có | Chưa có thông tin tài khoản/API token/webhook. |
| Sentry | Chưa có | Chưa có DSN. |
| CORS production | Chưa có | Chưa khai báo whitelist origin production. |

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 52/52 test pass (shared 7, API 32, web 6, admin 7).
- `npm run test:e2e -w @handmade/api`: 3/3 suites, 9/9 test pass trên `handmade_test`.
- `npm run build`: 4/4 workspace pass.
- `docker compose config --quiet`: pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` cho các Phase cần VNPAY, SMTP, Storage, GHN, Sentry và HTTPS staging. Không đánh dấu nghiệm thu thực địa.

**Files đã sửa/tạo:** `compose.yaml`, `.env.example`, `apps/api/package.json`, `apps/api/src/config/environment.ts`, `apps/api/vitest.e2e.config.ts`, `apps/api/test/commerce.e2e-spec.ts`, `scripts/run-api-e2e.mjs`, `docs/PROGRESS_PRODUCTION_PLAN.md`. File `.env` cục bộ chỉ được cập nhật URI MongoDB và tên DB test, không commit.

## Phase 1 — Đơn hàng, tồn kho, voucher và cá nhân hóa

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract dùng chung: số điện thoại Việt Nam, phường/xã bắt buộc khi checkout, SKU, UUID v4 Idempotency-Key, trạng thái/chuyển trạng thái, voucher hạn dùng/tổng lượt/lượt mỗi khách.
- API: `Idempotency-Key` và fingerprint; transaction MongoDB cho trừ kho → nhận voucher → tạo đơn; fallback hoàn tác trên MongoDB không hỗ trợ transaction có log lỗi; voucher được nhận và nhả atomically; hủy đơn và hoàn kho/voucher trong transaction; chặn COD cho đơn cá nhân hóa và khách hủy khi đã chế tác; API luôn tính tiền từ sản phẩm trong MongoDB.
- Web/Admin: form checkout dùng schema chung, nhập phường/xã, giữ key khi retry cùng payload, chặn COD cho đơn cá nhân hóa; admin quản lý hạn/lượt voucher và trạng thái `DELIVERED`.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 54/54 test pass (shared 8, API 33, web 6, admin 7).
- `npm run test:e2e -w @handmade/api`: 4/4 suites, 14/14 test pass trên `handmade_test`: tranh mua stock=1 có/không SKU, concurrent retry cùng key, voucher còn một lượt, hoàn tác insert lỗi, giới hạn mỗi khách/hết hạn, hủy hoàn voucher, từ chối giá gửi từ client, custom VNPAY và state machine.
- `npm run build`: 4/4 workspace pass.
- `git diff --check`: pass.

**Staging / External Verification:** Không có tích hợp dịch vụ ngoài mới trong Phase này. Nhánh transaction đã kiểm chứng trực tiếp với `rs0` cục bộ; kiểm thử tải và triển khai production vẫn thuộc Phase 9.

**Files đã làm:** `packages/shared-types/src/catalog.ts`, `packages/shared-types/src/commerce.ts`, `packages/shared-types/test/commerce-contract.test.ts`, `apps/api/src/modules/orders/order.schema.ts`, `orders.controller.ts`, `orders.repository.ts`, `orders.service.ts`, `orders.service.spec.ts`, `apps/api/src/modules/vouchers/voucher.schema.ts`, `vouchers.module.ts`, `apps/api/test/commerce.e2e-spec.ts`, `apps/api/test/checkout-concurrency.e2e-spec.ts`, `apps/web/src/features/commerce/customer-commerce-hub.tsx`, `customer-commerce-hub.test.tsx`, `voucher-bar.tsx`, `apps/web/src/app/(shop)/account/page.tsx`, `orders/track/page.tsx`, `apps/admin/src/app/marketing/page.tsx`, `apps/admin/src/features/orders/admin-orders-manager.tsx`, và file tiến độ này.

## Phase 2 — Tài khoản, phiên đăng nhập và bảo mật API

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED` (chốt sau lần chạy gate cuối của Phase 2).

- Contract dùng chung cho xác minh email, gửi lại xác minh, quên/đặt lại/đổi mật khẩu, refresh token và tra cứu đơn bằng mã kèm email hoặc 4 số cuối điện thoại.
- API lưu hash SHA-256 của token xác minh/đặt lại và refresh token; token xác minh/đặt lại dùng một lần và có hạn. Refresh token lưu trong MongoDB với index TTL, rotation atomically, phát hiện reuse và thu hồi toàn bộ phiên. Access token kiểm tra trạng thái tài khoản, role, `tokenVersion` và trạng thái phiên trên DB. Đổi/reset mật khẩu thu hồi token cũ. Không còn mật khẩu quản trị mặc định hardcode trong production code; `.env` cục bộ có mật khẩu phát sinh ngẫu nhiên (không commit).
- Rate limit Redis có fallback in-memory chỉ cho dev/test: login 5 lần/15 phút theo IP+email, đăng ký 30 lần/15 phút, quên mật khẩu/gửi lại xác minh 5 lần/15 phút, toàn API 300 lần/phút; trả 429 và `Retry-After`. CORS whitelist, security headers, HSTS trong production.
- Khóa overview/dashboard/leaderboard bump cho admin; wishlist/flash sale claim dùng actor JWT; activity GET chỉ admin/chính chủ, POST có token dùng actor JWT; tra cứu đơn công khai yêu cầu yếu tố thứ hai và ẩn chi tiết nhạy cảm. Web/Admin tự refresh và retry sau 401, có trang xác minh/đặt lại mật khẩu và UI đổi mật khẩu/gửi lại xác minh.
- Test: token rotation/reuse/logout, đổi/reset mật khẩu, token một lần/hết hạn, rate limit 429, ma trận anonymous/customer/artisan/admin, CORS/headers, tài khoản blocked, activity actor, redaction tra cứu đơn, retry 401 ở Web/Admin.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 59/59 test pass (shared 9, API 35, web 7, admin 8).
- `npm run test:e2e -w @handmade/api`: 5/5 suites, 20/20 test pass trên `handmade_test`.
- `npm run build`: 4/4 workspace pass.
- `git diff --check`: pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` — chưa có Resend/SMTP thật để gửi và bấm email xác minh/đặt lại trên staging; chưa có HTTPS staging và whitelist CORS production. Test email dùng outbox dev/test, chưa kiểm chứng giao nhận email thật.

**Files đã làm:** `packages/shared-types/src/commerce.ts`, `packages/shared-types/test/commerce-contract.test.ts`, `.env.example`, `apps/api/src/config/environment.ts`, `apps/api/src/main.ts`, `apps/api/src/app.module.ts`, `apps/api/src/database/redis/redis-kv.service.ts`, `apps/api/src/modules/auth/{auth-mail.service.ts,rate-limit-key.ts,auth.controller.ts,auth.module.ts,auth.service.ts,auth.service.spec.ts,user.schema.ts,users.repository.ts}`, controller/module `activity-logs`, controller `carts/categories/nosql-lab/orders/products/reviews/vouchers`, `apps/api/test/{auth-security.e2e-spec.ts,commerce.e2e-spec.ts}`, `scripts/run-api-e2e.mjs`, `apps/web/src/app/(shop)/account/{page.tsx,verify-email/page.tsx,reset-password/page.tsx}`, `apps/web/src/app/(shop)/orders/track/page.tsx`, `apps/web/src/features/{commerce,studio,catalog}`, `apps/admin/src/features/{admin-session.ts,admin-session.test.ts,products/products-admin-api.ts}`, `apps/admin/src/app/{page.tsx,orders/page.tsx,products/page.tsx,customers/page.tsx,marketing/page.tsx,nosql-lab/page.tsx}` và file tiến độ này.

## Phase 3 — VNPAY, hết hạn và đối soát

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract chung có `paymentExpiresAt`, thông tin ngân hàng, mã phản hồi và audit `paymentEvents`; trạng thái `EXPIRED` và kết quả đối soát.
- API cấu hình Sandbox/Production qua env, buộc HTTPS khi production; xác thực HMAC-SHA512 cho IPN/Return và `querydr`; IPN là nguồn cập nhật trạng thái, trả đúng mã `00/01/02/04/97/99`; xử lý lặp atomically; thất bại hủy đơn và hoàn kho/voucher trong transaction.
- Worker 60 giây dùng Redis distributed lock, quét theo batch; trước khi hủy gọi `querydr` và chỉ đánh dấu `EXPIRED` sau khi VNPAY xác nhận không thấy giao dịch và qua khoảng đệm 2 phút. Admin có API/UI đối soát; Web có trang Return URL xác thực chữ ký, poll trạng thái thật và nút trả tiền lại khi đơn còn hiệu lực.
- Test đơn vị cho URL ký, IPN, querydr ký request/verify response và HTTPS production. E2E trên `handmade_test` cho 6 mã IPN, return không thay đổi DB, rollback kho/voucher một lần, RBAC admin, đối soát và job hết hạn/near-paid.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 61/61 test pass (shared 9, API 37, web 7, admin 8).
- `npm run test:e2e -w @handmade/api`: 6/6 suites, 27/27 test pass.
- `npm run build`: 4/4 workspace pass.
- `git diff --check`: pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` — chưa có VNPAY Sandbox TMN code/hash secret, URL HTTPS staging và IPN công khai; `querydr` trong test dùng mock có chữ ký, chưa xác thực với cổng VNPAY thật.

**Files đã làm:** `packages/shared-types/src/commerce.ts`, `.env.example`, `apps/api/src/config/environment.ts`, `apps/api/src/database/redis/redis-kv.service.ts`, `apps/api/src/modules/orders/{order.schema.ts,orders.controller.ts,orders.module.ts,orders.repository.ts,orders.service.ts,vnpay.service.ts,vnpay.service.spec.ts,vnpay-expiry.worker.ts}`, `apps/api/test/vnpay.e2e-spec.ts`, `apps/web/src/app/(shop)/orders/vnpay-return/page.tsx`, `apps/admin/src/app/orders/page.tsx`, `apps/admin/src/features/orders/admin-orders-manager.tsx` và file tiến độ này.

## Phase 4 — Vận chuyển và COD

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract chung thêm gói vận chuyển, báo giá, ngày giao dự kiến, trạng thái thu hộ COD và dữ liệu giao thất bại/hoàn hàng.
- API `POST /shipping/quote` tính phí theo vùng, gói Tiêu chuẩn/Nhanh, ngưỡng miễn ship và lead time cá nhân hóa; `ShippingService` là nguồn công thức chung cho cart và checkout. Đơn lưu snapshot gói/ETA, COD riêng với trạng thái giao hàng.
- API chuyển `SHIPPING` → `DELIVERY_FAILED` (bắt buộc lý do) → `SHIPPING`/`RETURNED`; nhập lại kho hàng hoàn có xác nhận của admin, dùng transaction và `inventoryRestored`; hàng cá nhân hóa không được nhập kho bán mới. `DELIVERED` ghi COD do đơn vị vận chuyển thu nhưng chưa ghi `PAID`; admin đối soát `REMITTED_TO_SHOP` qua endpoint riêng trước `COMPLETED`.
- Web gọi báo giá theo địa chỉ trước checkout, cho chọn gói và hiển thị phí/ETA; tracking hiển thị gói, mã vận đơn, lần giao và tình trạng COD. Admin cập nhật mã vận đơn, lý do giao thất bại, giao lại/hoàn hàng và đối soát COD.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 63/63 test pass (shared 9, API 39, web 7, admin 8).
- `npm run test:e2e -w @handmade/api`: 7/7 suites, 29/29 test pass trên `handmade_test`.
- `npm run build`: 4/4 workspace pass.

**Staging / External Verification:** Chưa có đối tác vận chuyển thật; bảng giá nội bộ đã kiểm chứng tự động. Tích hợp GHN và nghiệm thu vận đơn thật thuộc Phase 8, hiện `PENDING_EXTERNAL_ENV`.

**Files đã làm:** `packages/shared-types/src/commerce.ts`, `apps/api/src/app.module.ts`, `apps/api/src/modules/shipping/{shipping.module.ts,shipping.controller.ts,shipping.service.ts,shipping.service.spec.ts}`, `apps/api/src/modules/carts/{carts.module.ts,carts.service.ts}`, `apps/api/src/modules/orders/{order.schema.ts,orders.controller.ts,orders.module.ts,orders.repository.ts,orders.service.ts,orders.service.spec.ts}`, `apps/api/src/modules/nosql-lab/nosql-lab.service.ts`, `apps/api/test/shipping.e2e-spec.ts`, `apps/web/src/features/commerce/customer-commerce-hub.tsx`, `apps/web/src/app/(shop)/orders/track/page.tsx`, `apps/admin/src/app/orders/page.tsx`, `apps/admin/src/features/orders/admin-orders-manager.tsx` và file tiến độ này.

## Phase 5 — Transactional Email

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED` cho 5 luồng email và outbox/retry.

- Contract chung thêm loại template, trạng thái và schema email log. Module `notifications` có template HTML tiếng Việt responsive, escape dữ liệu khách và nội dung cá nhân hóa; plain text giữ link thao tác.
- Outbox MongoDB lưu payload bằng AES-256-GCM, log `PENDING/SENT/FAILED`, claim theo lease, tối đa 3 lần thử với backoff; transport có console/in-memory cho dev/test, Resend HTTP và SMTP qua Nodemailer cho production. Thất bại của transport được ghi `FAILED`, không rollback đơn đã tạo.
- Auth phát email xác minh/đặt lại; order phát xác nhận đặt hàng, thanh toán VNPAY thành công/hết hạn, cập nhật chế tác/giao hàng. Test e2e xác minh event/log/transport và retry sau lỗi giả lập.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 68/68 test pass (shared 9, API 44, web 7, admin 8).
- `npm run test:e2e -w @handmade/api`: 8/8 suites, 31/31 test pass trên `handmade_test`. Lần chạy cuối có MongoDB/Redis thật; Cassandra/Neo4j tạm dừng vì Docker VM quá tải, các adapter dùng fallback. Tích hợp sống Cassandra/Neo4j đã qua gate của các Phase trước nhưng cần kiểm tra lại khi host đủ tài nguyên.
- `npm run build`: 4/4 workspace pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` — chưa có SMTP/Resend credentials, địa chỉ gửi được xác thực và HTTPS staging; email thật chưa được gửi tới hộp thư.

**Files đã làm:** `packages/shared-types/src/commerce.ts`, `.env.example`, `apps/api/package.json`, `package-lock.json`, `apps/api/src/config/environment.ts`, `apps/api/src/modules/notifications/{notifications.module.ts,email.service.ts,email-templates.ts,email-log.schema.ts,email-templates.spec.ts}`, `apps/api/src/modules/auth/{auth-mail.service.ts,auth.module.ts}`, `apps/api/src/modules/orders/{orders.module.ts,orders.service.ts}`, `apps/api/test/{notifications.e2e-spec.ts,vnpay.e2e-spec.ts}`, `apps/api/vitest.e2e.config.ts`, `apps/web/vitest.config.mts`, `apps/admin/vitest.config.mts` và file tiến độ này.

## Phase 6 — Checkout rõ ràng, hủy/đổi trả/hoàn tiền

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract chung thêm `OrderPreview` và schema yêu cầu sau bán, trạng thái, lý do, ảnh HTTPS và audit trail.
- API `POST /orders/preview` bắt xác thực khách hàng, đọc giá/tồn kho từ MongoDB, kiểm voucher và phí ship để trả tổng tiền cuối cùng. Web hiển thị SKU, lô nhuộm, cá nhân hóa, địa chỉ, voucher, phí ship, ngày giao và tổng tiền trước nút đặt hàng; nút chờ báo giá mới nhất.
- ReturnsModule cho khách gửi yêu cầu hủy/đổi trả/hoàn tiền; kiểm chủ đơn, trạng thái, cửa sổ 7 ngày, số lượng item, lý do hàng cá nhân hóa, chống yêu cầu đang mở trùng. Hủy COD/đơn VNPAY đã thanh toán trước chế tác trong transaction và ghi `PENDING_REFUND` khi cần. Admin duyệt/từ chối có lý do, xác nhận nhận hàng và chọn nhập kho atomically, xác nhận hoàn tiền với mã tham chiếu/số tiền; lưu `auditTrail` và gửi email cập nhật. Web có form; Admin có trang `/returns`.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 70/70 test pass (shared 9, API 44, web 9, admin 8).
- `npm run test:e2e -w @handmade/api`: 9/9 suites, 36/36 test pass trên `handmade_test`, gồm báo giá/7 ngày/trùng yêu cầu/quyền chủ đơn/hoàn kho/VNPAY đã trả/cá nhân hóa.
- `npm run build`: 4/4 workspace pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` cho giao dịch hoàn tiền VNPAY thật và email thông báo thật; API hiện ghi nhận hoàn tiền thủ công có mã tham chiếu do admin nhập, cần đối chiếu giao dịch thực tế trên staging.

**Files đã làm:** `packages/shared-types/src/commerce.ts`, `apps/api/src/app.module.ts`, `apps/api/src/modules/orders/{orders.controller.ts,orders.repository.ts,orders.service.ts}`, `apps/api/src/modules/returns/{return-request.schema.ts,returns.controller.ts,returns.module.ts,returns.service.ts}`, `apps/api/test/returns.e2e-spec.ts`, `apps/web/src/features/commerce/{customer-commerce-hub.tsx,checkout-review.test.tsx}`, `apps/admin/src/app/{layout.tsx,returns/page.tsx}` và file tiến độ này.

## Phase 7 — Kho, ảnh sản phẩm, CSKH và SEO

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract thêm `discontinued`, ngưỡng cảnh báo kho, gallery ảnh, SupportTicket và UploadPurpose. API lưu/đọc ngưỡng theo sản phẩm/biến thể, ẩn sản phẩm không active ở storefront/catalog/search, chuyển thao tác xóa sang lưu trữ để đơn cũ còn snapshot. Admin có bộ lọc sắp hết/hết hàng, form trạng thái/ngưỡng/biến thể, cảnh báo SKU trùng, tải nhiều ảnh, kéo thả và chọn ảnh bìa.
- `UploadsModule` nhận multipart tối đa 5 MB, kiểm magic bytes JPEG/PNG/WebP, kích thước tối đa 4096 px mỗi chiều, decode và re-encode bằng sharp để bỏ metadata. Local disk chỉ cho dev/test với đường dẫn giới hạn; production yêu cầu S3-compatible và URL CDN HTTPS. JSON body limit giảm còn 256 KB; ảnh local loại khỏi Git.
- `SupportModule` lưu phiếu MongoDB, gửi email xác nhận bằng outbox, giới hạn 5 yêu cầu/15 phút/IP. Admin xem và cập nhật trạng thái. Web thêm liên hệ, FAQ, giao hàng, đổi trả, bảo mật; Footer liên kết; metadata sản phẩm động, sitemap và robots.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 70/70 test pass (shared 9, API 44, web 9, admin 8).
- `npm run test:e2e -w @handmade/api`: 10/10 suites, 40/40 test pass trên `handmade_test`, gồm upload 3 định dạng/ảnh giả/SVG/quá 5 MB, ẩn sản phẩm, đơn cũ, rate limit và RBAC phiếu hỗ trợ.
- `npm run build`: 4/4 workspace pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` — chưa có S3/R2/CDN thật, SMTP/Resend thật hoặc HTTPS staging; luồng ảnh và email mới chỉ kiểm chứng tự động bằng local disk/outbox.

**Files đã làm:** `packages/shared-types/src/{catalog.ts,commerce.ts,support.ts,index.ts}`, `apps/api/src/modules/{uploads/,support/,products/product.schema.ts,products/products.repository.ts}`, `apps/api/src/{app.module.ts,main.ts,config/environment.ts}`, `apps/api/test/phase7.e2e-spec.ts`, `apps/admin/src/{app/layout.tsx,app/products/page.tsx,app/support/page.tsx,features/products/}`, `apps/web/src/{app/layout.tsx,app/robots.ts,app/sitemap.ts,app/(shop)/contact/,app/(shop)/faq/,app/(shop)/policies/,app/(shop)/products/[slug]/page.tsx}`, `.env.example`, `.gitignore`, `apps/api/package.json`, `package-lock.json` và file tiến độ này.

## Phase 8 — GHN API, vận đơn và webhook

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract thêm mã hãng `GHN`, thông tin kiện hàng, địa chỉ GHN, webhook và hành trình vận chuyển. API có `CarrierPort`, `GhnCarrierAdapter` và `ManualCarrierAdapter`. GHN dùng môi trường staging mặc định và chỉ bật qua env; gọi API tính phí, leadtime cho địa chỉ cũ, tạo vận đơn với `client_order_code` là mã đơn để retry an toàn, hủy, tra cứu và tạo URL in nhãn A5. Với địa chỉ 2 cấp mới, GHN `leadtime` v2 chưa hỗ trợ mã phường mới nên ETA báo giá dùng ước tính thận trọng 5 ngày; ETA vận đơn thực lấy từ GHN khi tạo thành công. Danh mục tỉnh/quận/phường cũ và tỉnh/phường mới được cache Redis 24 giờ. Khi timeout/5xx báo giá dùng giá thủ công; tạo vận đơn có thể dùng mã vận đơn thủ công do Admin nhập.
- Admin chỉ tạo vận đơn khi đơn `PACKAGING`, nhập kích thước/khối lượng, nhận mã GHN + ETA và chuyển `SHIPPING`; có nút in nhãn GHN. Web hiển thị lịch sử hành trình. Webhook yêu cầu custom header `x-ghn-webhook-token` trùng secret và đúng ShopID, kiểm mã vận đơn, xử lý trùng theo `OrderCode + Type + Time` bằng cập nhật MongoDB có điều kiện; ánh xạ vận chuyển, thất bại, giao thành công và hoàn hàng; COD chuyển `COLLECTED_BY_CARRIER` khi giao thành công. Hoàn hàng không tự nhập kho.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 74/74 test pass (shared 9, API 48, web 9, admin 8).
- `npm run test:e2e -w @handmade/api`: 11/11 suites, 44/44 test pass trên `handmade_test`, gồm webhook sai token/shop/tracking, lặp, toàn bộ trạng thái chính, COD, tạo vận đơn và fallback.
- `npm run build`: 4/4 workspace pass.
- Đối chiếu endpoint và payload với [GHN Developer Create Order](https://developer.ghn.vn/en/docs/order/create), [Calculate Fee](https://developer.ghn.vn/en/docs/order/calculate-fee), [Order Status Callback](https://developer.ghn.vn/en/docs/webhook/callback-order-status) và [Print Order](https://developer.ghn.vn/en/docs/order/print).

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` — chưa có GHN token, ShopId, webhook custom header, tài khoản staging và HTTPS callback; chỉ có mock API + E2E nội bộ.

**Files đã làm:** `packages/shared-types/src/commerce.ts`, `.env.example`, `apps/api/src/config/environment.ts`, `apps/api/src/modules/shipping/{shipping.module.ts,shipping.controller.ts,shipping-webhook.controller.ts,shipping-webhook.service.ts,carriers/}`, `apps/api/src/modules/orders/{order.schema.ts,orders.controller.ts,orders.repository.ts,orders.service.ts}`, `apps/api/test/ghn.e2e-spec.ts`, `apps/admin/src/{app/orders/page.tsx,features/orders/admin-orders-manager.tsx}`, `apps/web/src/app/(shop)/orders/track/page.tsx` và file tiến độ này.

## Phase 9 — Vận hành, giám sát và release gate

**Code & Auto Tests:** `CODE_AND_AUTO_TESTS_PASSED`.

- Contract chung thêm schema readiness và request log. API gắn UUID `x-request-id`, JSON log có userId/orderCode khi có, lọc đường dẫn nhạy cảm và không log body/header; lỗi 5xx được gửi Sentry nếu có DSN, phản hồi lỗi ngoài ý muốn được chuẩn hóa. Web/Admin khởi tạo Sentry server/client khi có DSN với thu thập PII bị tắt. Readiness yêu cầu MongoDB + Redis; Cassandra/Neo4j chỉ bắt buộc khi `REQUIRE_EXTENDED_DATABASES=true`.
- Backup nén `mongodump`, mã hóa AES-256-GCM, đẩy bucket riêng và giữ 7 bản daily/4 bản weekly. Restore verify giải mã vào database tạm, kiểm bốn collection cốt lõi và xóa database tạm. Đã chạy local end-to-end với MongoDB replica set: `san_pham=20`, `don_hang=13`, `nguoi_dung=11`, `ma_giam_gia=3` tại thời điểm kiểm; bản test dùng khóa mã hóa tạm và file local, chưa kiểm S3/R2 thật.
- GitHub Actions chạy `npm ci`, typecheck, unit/UI, API e2e trên `handmade_test`, build và `npm audit --audit-level=high` trên PR/push main. Runbook có checklist HTTPS, secret, VNPAY Sandbox/Production, backup/restore, cảnh báo và rollback. `render.yaml` khai báo các env triển khai; giá trị secret chờ cấu hình thật.
- Cập nhật Next.js 16.5, Vitest 5.1, Zod 4.6 và Nest CLI 12 để xử lý cảnh báo security; schema `z.record` chuyển API 2 tham số. Build Next.js dùng Webpack vì Turbopack cần mở cổng nội bộ và bị sandbox chặn. `npm audit --audit-level=high` exit 0: 0 high/critical, còn 2 low của dependency transitively qua Nest CLI.
- `npm run typecheck`: 5/5 task pass.
- `npm run test`: 75/75 test pass (shared 9, API 49, web 9, admin 8).
- `npm run test:e2e -w @handmade/api`: 11/11 suites, 45/45 test pass trên `handmade_test`.
- `npm run build`: 4/4 workspace pass.

**Staging / External Verification:** `PENDING_EXTERNAL_ENV` — chưa có HTTPS staging, Sentry DSN, secret manager, VNPAY Sandbox, SMTP/Resend, S3/R2 và GHN. Restore đã diễn tập trên MongoDB cục bộ với file mã hóa cục bộ, chưa xác minh tải bản backup mới nhất từ Object Storage ngoài hoặc cảnh báo thực tế. Không mở bán cho tới khi checklist [runbook](RUNBOOK_PRODUCTION.md) được nghiệm thu trên staging.

**Files đã làm:** `packages/shared-types/src/{operations.ts,index.ts,catalog.ts,commerce.ts}`, `apps/api/src/{common/logging/,config/environment.ts,health/health.controller.ts,main.ts,modules/auth/auth.service.ts,modules/orders/orders.service.ts}`, `apps/api/test/health.e2e-spec.ts`, `apps/web/src/{instrumentation.ts,instrumentation-client.ts,sentry.server.config.ts}`, `apps/admin/src/{instrumentation.ts,instrumentation-client.ts,sentry.server.config.ts}`, `database-scripts/backup/{backup.mjs,backup.sh,restore-verify.mjs,restore-verify.sh}`, `.github/workflows/ci.yml`, `docs/RUNBOOK_PRODUCTION.md`, `.env.example`, `render.yaml`, `apps/{api,web,admin}/package.json`, `apps/{web,admin}/tsconfig.json`, `packages/shared-types/package.json`, `package-lock.json` và file tiến độ này.

| Phase | Code & Auto Tests | Staging / External Verification | Commit |
| --- | --- | --- | --- |
| 0 — Preflight | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV cho dịch vụ ngoài | `6f4b056` |
| 1 — Đơn hàng, kho, voucher | CODE_AND_AUTO_TESTS_PASSED | Không yêu cầu dịch vụ ngoài | `feat(phase-1)` — xem `git log --oneline` |
| 2 — Tài khoản, bảo mật | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-2)` — xem `git log --oneline` |
| 3 — VNPAY | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-3)` — xem `git log --oneline` |
| 4 — Giao hàng, COD | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-4)` — xem `git log --oneline` |
| 5 — Email | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-5)` — xem `git log --oneline` |
| 6 — Checkout, đổi trả | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-6)` — xem `git log --oneline` |
| 7 — Kho, ảnh, CSKH | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-7)` — xem `git log --oneline` |
| 8 — GHN | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-8)` — xem `git log --oneline` |
| 9 — Vận hành | CODE_AND_AUTO_TESTS_PASSED | PENDING_EXTERNAL_ENV | `feat(phase-9)` — xem `git log --oneline` |

Không chuyển Phase khi Phase hiện tại chưa có code, các test bắt buộc và toàn bộ lệnh kiểm chứng xanh.
