# Triển khai HTTPS staging

Trạng thái ngày 07/12/2026: mã nguồn đã sẵn sàng triển khai, **chưa có staging công khai**. Repo chưa có Git remote; đăng nhập GitHub CLI hiện không hợp lệ. Chưa có tài khoản hosting, MongoDB/Redis staging hoặc credential VNPAY/SMTP/S3/GHN/Sentry. Không dùng `.env` cục bộ hoặc dữ liệu khách thật cho staging.

## Trước khi tạo Blueprint

1. Kết nối lại GitHub, tạo repo riêng tư và push nhánh đã kiểm thử. Bật CI; chỉ triển khai commit có typecheck, unit/UI, API e2e, build và audit đạt. Không đặt `.env` hoặc secret trong repo.
2. Tạo MongoDB staging có replica set và Redis staging độc lập. Dùng DB riêng, ví dụ `handmade_staging`; tạo tài khoản DB quyền tối thiểu. Chỉ cho phép API staging truy cập. Tạo tài khoản Render và kết nối repo.
3. Trong Render, chọn **New Blueprint**, repo/branch staging và **Blueprint Path `render.staging.yaml`**. Kiểm tra ba dịch vụ API/Web/Admin, vùng, gói và chi phí trong màn hình preview trước khi deploy. Render cấp URL HTTPS cho từng dịch vụ.
4. Điền các biến `sync: false` trong Dashboard. `NEXT_PUBLIC_API_BASE_URL` trên Web/Admin phải là `https://<api-staging>/api/v1`; đặt **trước khi build** vì mã trình duyệt được đóng gói khi build. `CORS_ALLOWED_ORIGINS` là hai origin Web/Admin HTTPS phân cách dấu phẩy; `WEB_PUBLIC_URL` là origin Web; `VNPAY_RETURN_URL` là `https://<web-staging>/orders/vnpay-return`. Tạo `ADMIN_PASSWORD` ngẫu nhiên tối thiểu 12 ký tự. Dùng `EMAIL_PROVIDER=smtp` hoặc `resend`, bucket ảnh S3/R2, DSN Sentry khi đã có credential. Cập nhật env rồi redeploy Web/Admin nếu URL API thay đổi.
5. Cấu hình callback/IPN VNPAY và GHN tới API staging theo đường dẫn trong ứng dụng. Không bật `GHN_ENABLED=true` trước khi token, ShopId và webhook secret đã được cấu hình. `VNPAY_ENV` giữ `sandbox` trong toàn bộ staging. Đặt bucket backup riêng và chạy diễn tập restore theo runbook.

## Smoke test sau deploy

- `GET https://<api-staging>/api/v1/health/live` và `/ready` trả 200; Web/Admin tải qua HTTPS, console không có mixed content hoặc API localhost.
- Kiểm đăng ký, xác minh email, đăng nhập, phân quyền Admin, checkout COD và đơn 1 sản phẩm còn 1 chiếc.
- Kiểm VNPAY Sandbox thành công/thất bại/IPN lặp/hết hạn; email nhận thật; upload ảnh S3/R2; báo giá, tạo vận đơn, webhook GHN; Sentry lỗi thử; backup lên bucket riêng và `restore-verify.sh` tải bản mới nhất.
- Đối chiếu đơn, tồn kho, voucher, COD, vận đơn và email log. Ghi bằng chứng, URL và thời điểm vào `docs/PROGRESS_PRODUCTION_PLAN.md`; chỉ khi đó đổi trạng thái `STAGING_AND_EXTERNAL_VERIFIED`.

## Điểm chặn hiện tại

Chưa thể chạy bước tạo Blueprint và smoke test ngoài Internet nếu chưa có repo/đăng nhập GitHub, tài khoản Render, MongoDB/Redis staging và các credential dịch vụ. Không gửi secret trong chat; cấu hình trực tiếp trong secret manager/Dashboard.
