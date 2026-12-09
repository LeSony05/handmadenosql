# Bộ phận giao hàng của shop

Mở trang `/delivery` trên ứng dụng Admin. Quản trị viên tạo tài khoản nhân viên giao hàng tại đây; nhân viên đăng nhập cùng trang. Tài khoản `delivery` chỉ có quyền xem các đơn được phân công. Trang quản lý sản phẩm, khách hàng, thanh toán và đối soát COD vẫn dành cho Admin.

## Quy trình giao nội bộ

1. Admin xác nhận đơn và chuyển sang `PACKAGING`, sau đó chọn nhân viên trong mục **Bộ phận giao hàng**. Có thể đổi người giao khi kiện chưa được nhận.
2. Nhân viên xác nhận **Đã nhận kiện**. Hệ thống chuyển đơn sang `SHIPPING` và cấp mã theo dõi nội bộ.
3. Khi giao thành công, nhân viên nhập tên người nhận. Với đơn COD, phải xác nhận đúng số tiền thu hộ. Hệ thống ghi lịch sử và đặt COD ở trạng thái đã thu, chờ đối soát.
4. Nếu giao thất bại, nhân viên bắt buộc nhập lý do. Admin quyết định giao lại hoặc hoàn hàng theo luồng đơn hiện có.
5. Chỉ Admin xác nhận tiền COD đã về shop và hoàn tất đơn.

Khách thấy trạng thái tiếng Việt trong **Đơn hàng của tôi**, có liên kết **Xem tiến độ và giao hàng** sang `/orders/track`. Trang tra cứu cần mã đơn cùng email hoặc 4 số cuối điện thoại, hiển thị các mốc nhận kiện/giao hàng và lý do giao thất bại. Mỗi lần nhân viên cập nhật nhận kiện, giao thành công hoặc thất bại, API đưa email thông báo vào outbox; email chỉ được gửi ra ngoài khi cấu hình `EMAIL_PROVIDER=smtp` hoặc `resend` với tài khoản thật. Đơn gửi GHN tiếp tục được tạo và xử lý tại `/orders` của Admin; không phân công cho nhân viên giao nội bộ.

## Phạm vi kiểm chứng

API E2E trên `handmade_test` kiểm tra phân quyền, đơn được phân công, đổi người trước khi nhận kiện, nhận kiện đồng thời, giao thất bại, giao lại, xác nhận người nhận/COD và cấm nhân viên đối soát tiền. Chưa có bằng chứng giao thực tế, chữ ký hoặc ảnh bàn giao; vận hành thật cần đối chiếu kiện hàng và tiền COD theo ca trước khi Admin bấm đối soát.
