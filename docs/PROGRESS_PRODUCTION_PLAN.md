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

## Phase 1–9

| Phase | Code & Auto Tests | Staging / External Verification | Commit |
| --- | --- | --- | --- |
| 1 — Đơn hàng, kho, voucher | PENDING | PENDING | — |
| 2 — Tài khoản, bảo mật | PENDING | PENDING | — |
| 3 — VNPAY | PENDING | PENDING_EXTERNAL_ENV | — |
| 4 — Giao hàng, COD | PENDING | PENDING | — |
| 5 — Email | PENDING | PENDING_EXTERNAL_ENV | — |
| 6 — Checkout, đổi trả | PENDING | PENDING | — |
| 7 — Kho, ảnh, CSKH | PENDING | PENDING_EXTERNAL_ENV | — |
| 8 — GHN | PENDING | PENDING_EXTERNAL_ENV | — |
| 9 — Vận hành | PENDING | PENDING_EXTERNAL_ENV | — |

Không chuyển Phase khi Phase hiện tại chưa có code, các test bắt buộc và toàn bộ lệnh kiểm chứng xanh.
