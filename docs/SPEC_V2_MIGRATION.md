# Di chuyển dữ liệu cho SPEC v2

Chạy các bước này trên bản sao staging và tạo backup MongoDB trước khi ghi dữ liệu thật. Hai script mặc định chỉ đọc; `--apply` mới ghi. Không dùng dữ liệu khách thật trong test tự động.

## Quyền owner

Chọn đúng email quản trị viên hợp lệ qua `OWNER_EMAIL`, rồi chạy:

```sh
MONGODB_URI='mongodb://…' OWNER_EMAIL='owner@example.com' node apps/api/scripts/migrate-admin-owner.mjs
MONGODB_URI='mongodb://…' OWNER_EMAIL='owner@example.com' node apps/api/scripts/migrate-admin-owner.mjs --apply
```

Script chỉ tự chuyển khi có đúng một tài khoản `admin` cũ, thu hồi các phiên cũ và lưu audit trong cùng transaction. Chạy lại không nâng thêm quyền. Tài khoản owner cuối cùng không thể bị hạ quyền qua API.

## Yêu cầu đổi trả cũ

```sh
MONGODB_URI='mongodb://…' node apps/api/scripts/backfill-return-skus.mjs
MONGODB_URI='mongodb://…' node apps/api/scripts/backfill-return-skus.mjs --apply
```

Script chỉ gắn SKU và vị trí dòng khi xác định duy nhất từ đơn gốc. Các yêu cầu cùng sản phẩm nhưng nhiều dòng hoặc nhiều SKU không rõ ràng sẽ được liệt kê để kiểm tra thủ công; hệ thống từ chối nhập kho hay hoàn tiền sai dòng. Chạy lại an toàn. Bản ghi đã cập nhật có `RETURN_SKU_BACKFILL` trong `business_audit`.

## Giá vốn đầu kỳ

Giá vốn dùng bình quân gia quyền. Owner nhập giá vốn đầu kỳ cho từng SKU đang có tồn qua trang **Kho** hoặc `POST /api/v1/inventory/opening-costs` trước khi nhập phiếu mua mới. Giá vốn chưa biết được giữ là `null` trong snapshot đơn và báo cáo, không tự điền số 0. Phiếu nhập mới cập nhật bình quân gia quyền trong transaction.

## Khôi phục

Rollback dữ liệu bằng bản backup đã kiểm chứng trước migration; hai script không xóa dữ liệu. Nếu cần sửa một bản ghi riêng lẻ, thực hiện bút toán/audit bổ sung theo phê duyệt của owner, không xóa lịch sử giao dịch. Chưa chạy hai script này trên dữ liệu thật hoặc staging trong đợt thay đổi mã nguồn này.
