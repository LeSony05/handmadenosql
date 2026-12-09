# Kiểm tra giao diện Web và Admin — 07/12/2026

## Kiểm tra lại Web khách hàng — 09/12/2026

Đã mở lại Web với 4 cơ sở dữ liệu hoạt động, tìm `Tulip` (2 sản phẩm), mở chi tiết Bộ kit móc Tulip và thêm vào giỏ. Giỏ gồm len 68.000đ và kit 159.000đ, tạm tính 227.000đ, phí giao dự kiến 30.000đ, tổng dự kiến 257.000đ. Đã kiểm tra trang tài khoản/đăng ký; chưa tạo đơn hoặc thanh toán thật.

Trang chủ, tài khoản và giỏ hàng vừa khung 390 px. Đã đổi thẻ Flash Sale sang một cột ở 390 px để hiện đủ ảnh, giá và nút mua: [ảnh Flash Sale mobile](screenshots/web-user-flash-sale-mobile.jpg).

## Bản Admin theo mẫu `al-kc` — 08/12/2026

Đã lấy giao diện trong `/Users/nhuy/al-kc/admin` làm tham chiếu cho khung quản trị: sidebar xanh đậm, điểm nhấn vàng, thanh trên cùng, menu mobile dạng ngăn kéo, nút thu gọn sidebar, trạng thái mục đang chọn và khối tài khoản/đăng xuất. Các module nghiệp vụ Mây & Len vẫn dùng dữ liệu và API hiện tại.

Đã kiểm tra trên trình duyệt ở 1280 px và 390 px; trang Sản phẩm và Đơn hàng không tràn ngang ở 390 px. Đăng nhập, điều hướng, thu gọn/mở menu và đăng xuất hoạt động. Ảnh sau khi chỉnh:

- [Dashboard desktop](screenshots/admin-al-kc-desktop.jpg)
- [Dashboard mobile](screenshots/admin-al-kc-mobile.jpg)
- [Menu mobile](screenshots/admin-al-kc-mobile-menu.jpg)

## Phạm vi và kết quả

- Đã mở 15 trang Web và 9 trang Admin trên trình duyệt, chụp toàn trang; kiểm tra thêm các màn hình Web/Admin ở khung 390 px.
- Đã thử luồng khách: mở danh sách sản phẩm, tìm `Tulip` (2 kết quả), mở chi tiết, thêm sản phẩm vào giỏ; giỏ hiển thị 68.000đ hàng + 30.000đ phí giao dự kiến = 98.000đ. Nút đặt hàng yêu cầu đăng nhập.
- Đã thử đăng nhập Admin và đi từ Dashboard sang Đơn hàng; phiên đăng nhập được khôi phục khi điều hướng. Đã thêm trạng thái khôi phục phiên để tránh biểu mẫu đăng nhập chớp thoáng qua.
- Đã sửa tràn ngang trên Web và Admin ở 390 px, chỉnh nhãn giỏ hàng/thanh toán, hiển thị các ô nhập rõ hơn, và sửa liên kết từ Admin sang Web theo cấu hình.
- Lần chạy cuối: `npm run typecheck` đạt 5/5 tác vụ, `npm run test` đạt 77/77 ca trong 25 bộ test, `npm run build` đạt 4/4 tác vụ.

## Giới hạn nghiệm thu

- Môi trường Docker/MongoDB cục bộ đã chậm và timeout khi chụp lại Admin: Dashboard từng tải được dữ liệu, sau đó API `/api/v1/nosql-lab/dashboard` trả HTTP 500. Các ảnh Admin desktop hiện có thể chứa trạng thái tải/đăng nhập/lỗi; cần chụp lại và thử tiếp khi DB ổn định. Ảnh giỏ hàng có sản phẩm ở bản mobile được chụp trước khi DB timeout.
- Chưa gửi đơn hàng thật, chưa thanh toán VNPAY, chưa gửi email, chưa tạo vận đơn GHN; chưa có tài khoản dịch vụ ngoài và HTTPS staging. Các luồng này chưa được nghiệm thu thủ công.
- Nhiều sản phẩm mẫu đang dùng hình minh họa; cần ảnh sản phẩm thật và rà nội dung kinh doanh trước khi mở bán.
- Ảnh trang chủ được chụp trước khi thêm hình dự phòng cho Flash Sale; API đã không trả dữ liệu khi định chụp lại phần này.

## Ảnh Web desktop

| Trang | Ảnh |
| --- | --- |
| Trang chủ | [web-home.jpg](screenshots/web-home.jpg) |
| Danh sách sản phẩm | [web-products.jpg](screenshots/web-products.jpg) |
| Chi tiết sản phẩm | [web-product-detail.jpg](screenshots/web-product-detail.jpg) |
| Xưởng phối len | [web-studio.jpg](screenshots/web-studio.jpg) |
| Giỏ hàng | [web-cart.jpg](screenshots/web-cart.jpg) |
| Tài khoản | [web-account.jpg](screenshots/web-account.jpg) |
| Xác minh email | [web-verify-email.jpg](screenshots/web-verify-email.jpg) |
| Đặt lại mật khẩu | [web-reset-password.jpg](screenshots/web-reset-password.jpg) |
| Tra cứu đơn | [web-track-order.jpg](screenshots/web-track-order.jpg) |
| Kết quả VNPAY | [web-vnpay-return.jpg](screenshots/web-vnpay-return.jpg) |
| Liên hệ | [web-contact.jpg](screenshots/web-contact.jpg) |
| FAQ | [web-faq.jpg](screenshots/web-faq.jpg) |
| Chính sách giao hàng | [web-shipping-policy.jpg](screenshots/web-shipping-policy.jpg) |
| Chính sách đổi trả | [web-returns-policy.jpg](screenshots/web-returns-policy.jpg) |
| Bảo mật | [web-privacy-policy.jpg](screenshots/web-privacy-policy.jpg) |

## Ảnh Admin desktop

| Trang | Ảnh |
| --- | --- |
| Dashboard | [admin-dashboard.jpg](screenshots/admin-dashboard.jpg) |
| Sản phẩm | [admin-products.jpg](screenshots/admin-products.jpg) |
| Danh mục | [admin-categories.jpg](screenshots/admin-categories.jpg) |
| Đơn hàng | [admin-orders.jpg](screenshots/admin-orders.jpg) |
| Đổi trả | [admin-returns.jpg](screenshots/admin-returns.jpg) |
| Hỗ trợ | [admin-support.jpg](screenshots/admin-support.jpg) |
| Khuyến mãi | [admin-marketing.jpg](screenshots/admin-marketing.jpg) |
| Khách hàng | [admin-customers.jpg](screenshots/admin-customers.jpg) |
| NoSQL Lab | [admin-nosql-lab.jpg](screenshots/admin-nosql-lab.jpg) |

## Ảnh mobile 390 px

| Trang | Ảnh |
| --- | --- |
| Web trang chủ | [mobile-web-home.jpg](screenshots/mobile-web-home.jpg) |
| Web sản phẩm | [mobile-web-products.jpg](screenshots/mobile-web-products.jpg) |
| Web chi tiết | [mobile-web-product.jpg](screenshots/mobile-web-product.jpg) |
| Web giỏ hàng | [mobile-web-cart.jpg](screenshots/mobile-web-cart.jpg) |
| Web giỏ hàng sau chỉnh ô mã giảm giá | [mobile-web-cart-final.jpg](screenshots/mobile-web-cart-final.jpg) |
| Admin đơn hàng | [mobile-admin-orders.jpg](screenshots/mobile-admin-orders.jpg) |
