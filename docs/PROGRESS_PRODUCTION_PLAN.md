# Tiến độ triển khai Production Readiness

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

## Phase 2–9

| Phase | Code & Auto Tests | Staging / External Verification | Commit |
| --- | --- | --- | --- |
| 1 — Đơn hàng, kho, voucher | CODE_AND_AUTO_TESTS_PASSED | Không yêu cầu dịch vụ ngoài | `feat(phase-1)` — xem `git log --oneline` |
| 2 — Tài khoản, bảo mật | PENDING | PENDING | — |
| 3 — VNPAY | PENDING | PENDING_EXTERNAL_ENV | — |
| 4 — Giao hàng, COD | PENDING | PENDING | — |
| 5 — Email | PENDING | PENDING_EXTERNAL_ENV | — |
| 6 — Checkout, đổi trả | PENDING | PENDING | — |
| 7 — Kho, ảnh, CSKH | PENDING | PENDING_EXTERNAL_ENV | — |
| 8 — GHN | PENDING | PENDING_EXTERNAL_ENV | — |
| 9 — Vận hành | PENDING | PENDING_EXTERNAL_ENV | — |

Không chuyển Phase khi Phase hiện tại chưa có code, các test bắt buộc và toàn bộ lệnh kiểm chứng xanh.
