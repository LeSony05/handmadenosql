# Runbook vận hành May & Len

## Điều kiện mở bán

1. Dựng Web, Admin và API sau HTTPS; ép HTTP sang HTTPS. Đặt `CORS_ALLOWED_ORIGINS` đúng hai origin HTTPS, `WEB_PUBLIC_URL` và `VNPAY_RETURN_URL` HTTPS. Kiểm tra `/api/v1/health/live` và `/api/v1/health/ready`; chỉ cho nhận traffic khi ready trả 200. MongoDB replica set và Redis phải hoạt động; Cassandra/Neo4j chỉ bắt buộc khi `REQUIRE_EXTENDED_DATABASES=true`.
2. Tạo secret riêng từng môi trường bằng trình quản lý bí mật: `JWT_SECRET` (ít nhất 32 ký tự ngẫu nhiên), `VNPAY_HASH_SECRET`, SMTP/Resend, `S3_SECRET_ACCESS_KEY`, `GHN_TOKEN`, `GHN_WEBHOOK_TOKEN`, `BACKUP_ENCRYPTION_KEY`. Không dùng mật khẩu mẫu trong `.env.example`. Chỉ cấp quyền tối thiểu, không ghi secret vào Git/log.
3. Cấu hình VNPAY Sandbox với HTTPS return và IPN công khai. Thử giao dịch thành công, thất bại, callback lặp, đơn hết hạn, query đối soát; kiểm MongoDB và admin. Chuyển `VNPAY_ENV=production`, URL cổng production và cặp TMN/secret production chỉ sau khi Sandbox đạt. Đối chiếu đối soát/hoàn tiền với VNPAY thực tế trước khi xác nhận hoàn tiền.
4. Bật `EMAIL_PROVIDER=smtp` hoặc `resend`, `EMAIL_FROM` đã xác thực. Thử 5 luồng email và retry/outbox; xem hộp thư thật. Đặt `STORAGE_DRIVER=s3`, bucket ảnh và `STORAGE_PUBLIC_URL` CDN HTTPS; thử ảnh JPEG/PNG/WebP. Bật GHN bằng `GHN_ENABLED=true`, token, ShopId, webhook secret và callback HTTPS; thử báo giá, tạo/hủy vận đơn, in nhãn, callback giao thành công/thất bại/hoàn.
5. Bật `SENTRY_DSN` riêng trên API/Web/Admin và `NEXT_PUBLIC_SENTRY_DSN` trên Web/Admin. Tạo lỗi kiểm thử không chứa PII; xác nhận Sentry nhận lỗi 5xx và lỗi trình duyệt. Kiểm tra JSON log có `requestId`, `userId`, `orderCode` khi áp dụng, không có password/token/hash. Gắn x-request-id khi điều tra sự cố.

## Sao lưu và khôi phục

- Tạo bucket backup **riêng bucket ảnh** và khóa S3 chỉ đủ quyền đối với bucket đó. Cấu hình `BACKUP_S3_*` và `BACKUP_ENCRYPTION_KEY` (32 byte base64) trong secret manager. Chạy `database-scripts/backup/backup.sh` theo lịch ít nhất mỗi ngày. Script nén `mongodump`, mã hóa AES-256-GCM, lưu 7 bản daily và 4 bản weekly (bản weekly tạo vào Chủ nhật UTC); dữ liệu tạm có quyền 0600 và được dọn sau chạy. Theo dõi exit code và tuổi bản backup mới nhất. Giữ bản backup ngoài server chính; có thể thêm Object Lock/retention của nhà cung cấp.
- Hàng tuần chạy `database-scripts/backup/restore-verify.sh`. Script tải bản daily mới nhất, giải mã, khôi phục vào database tạm `handmade_restore_verify_*`, kiểm tra bốn collection cốt lõi và số bản ghi, rồi xóa database tạm. Có thể truyền đường dẫn file `.enc` để diễn tập local. Nếu thất bại, dừng release và điều tra trước khi xóa bản backup cũ. Lưu key mã hóa cũ cho tới khi tất cả bản backup dùng key đó hết hạn; luân chuyển key bằng cách cập nhật secret manager, chạy backup mới, xác minh restore và chỉ sau thời gian lưu trữ mới hủy key cũ.
- Diễn tập khôi phục toàn bộ môi trường cô lập trước khi mở bán và sau mỗi thay đổi schema lớn. Kiểm tra số đơn/tồn kho/voucher so với snapshot, rồi diễn tập phục hồi từ mốc thời gian sự cố theo quy trình MongoDB của nhà cung cấp.

## Cảnh báo và xử lý

| Tín hiệu | Ngưỡng gợi ý | Thao tác |
| --- | --- | --- |
| 5xx API | >1% trong 5 phút hoặc >5 lỗi/phút | Xem Sentry/log theo requestId, kiểm `/ready`, rollback nếu do release |
| VNPAY IPN lỗi | Bất kỳ chuỗi 3 lỗi trong 5 phút | Kiểm chữ ký, callback HTTPS, đối soát mã đơn và trạng thái trên cổng |
| Job hết hạn đơn | Không có heartbeat/chạy trong 10 phút | Kiểm worker/Redis, chạy lại job idempotent, đối soát kho |
| Email thất bại | 3 lần liên tiếp hoặc outbox FAILED tăng | Kiểm provider, DNS, quota; sửa rồi retry outbox |
| Disk/RAM | >80% trong 10 phút | Mở rộng tài nguyên, kiểm log và file tạm, không xóa backup duy nhất |
| Backup | Không có bản daily mới trong 26 giờ hoặc restore verify lỗi | Chặn deploy, kiểm Mongo/S3/key và chạy lại backup/restore |

## Release, rollback và secret rotation

1. Mỗi PR phải qua `.github/workflows/ci.yml`: `npm ci`, typecheck, test, API e2e trên `handmade_test`, build và `npm audit --audit-level=high`. Chỉ deploy commit đã pass; lưu commit hash, thời điểm và thay đổi migration.
2. Triển khai staging trước, chạy lại smoke test checkout COD/VNPAY, email, upload, GHN và restore. Đối chiếu cấu hình HTTPS/secret và cảnh báo. Sau đó deploy production theo từng phần, theo dõi 5xx và conversion trong 30 phút.
3. Nếu deploy lỗi, ngừng rollout, chuyển traffic về bản build/commit trước, giữ nguyên dữ liệu, kiểm migration tương thích ngược và log theo requestId. Nếu dữ liệu sai, cô lập write path, chụp snapshot và khôi phục theo diễn tập; không chạy restore đè production trực tiếp. Báo sự cố và đối soát đơn/thanh toán trước khi mở lại.
4. Xoay secret định kỳ hoặc khi lộ: cấp credential mới song song, cập nhật secret manager, deploy, xác nhận kết nối và callback, thu hồi credential cũ. Với JWT, phiên cũ cần đăng nhập lại nếu đổi secret. Với VNPAY/GHN, phối hợp thời điểm đổi với nhà cung cấp và kiểm callback ngay sau đổi.
