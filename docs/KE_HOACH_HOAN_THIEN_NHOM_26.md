# Kế hoạch hoàn thiện và nghiệm thu Mây & Len

Đặc tả gốc nằm trong `Nhom_26_Dạc_Ta_Ung_Dung.docx`, mục 2.5.3, chương 3 và chương 4. Báo cáo Word đã cập nhật theo kết quả nghiệm thu ngày 05/12/2026. Video demo ghi lại phiên bản nghiệm thu ngày 05/12/2026, từ lọc catalog đến giỏ hàng, xưởng phối len và kiểm tra trạng thái bốn dịch vụ. Tài liệu này đối chiếu từng yêu cầu với mã nguồn và xác định điều kiện nghiệm thu.

## Thứ tự thực hiện

| Đợt | Việc cần làm | Điều kiện nghiệm thu |
| --- | --- | --- |
| 1. Catalog và mô hình MongoDB | Đọc mẫu thuộc tính; tạo danh mục con; lọc theo khoảng giá, thuộc tính và lô nhuộm; sửa biểu mẫu nhiều SKU | Danh mục con có đường dẫn tổ tiên đúng, slug trùng bị từ chối, bộ đếm facet trả về trên toàn bộ kết quả, đổi trang giữ bộ lọc |
| 2. Giỏ hàng và đơn | Tách phiên khách, kiểm soát quyền giỏ thành viên, giữ các dòng cá nhân hóa riêng, trừ đúng lô và lưu snapshot | Hai tên thêu cùng SKU tạo hai dòng; SKU không hợp lệ bị từ chối; tranh một SKU tồn kho một chỉ có một đơn thành công; giá/địa chỉ trong đơn giữ nguyên sau thay đổi |
| 3. Xưởng, thanh toán và đánh giá | Kiểm soát chuyển trạng thái, bổ sung thông tin chế tác, nhận IPN VNPAY, cho thành viên tải ảnh đánh giá | Đơn mua sẵn bỏ qua chế tác; đơn custom có thợ; IPN sai chữ ký/số tiền bị từ chối; lặp IPN thành công không ghi hai lần; chỉ chủ đơn đã giao mới được đánh giá |
| 4. Kiểm thử và nộp | Chạy build, typecheck, unit, API e2e và xác nhận hệ thống với dữ liệu tách biệt; đối chiếu báo cáo và quay lại các màn hình mới khi cần | Nhật ký có lệnh, trạng thái từng cơ sở dữ liệu và kết quả thực tế; báo cáo phân biệt mục đã kiểm thử và mục cần cấu hình |

Đợt 1 cung cấp danh mục và SKU cho đợt 2. Đợt 2 phải vượt qua ca tranh tồn trước khi nghiệm thu thanh toán và chế tác ở đợt 3. Đợt 4 dùng cùng một đơn custom để đối chiếu MongoDB, Redis, Cassandra và Neo4j. Khi chạy lại để nộp bài, dự trù một buổi cho setup và demo nghiệp vụ, một buổi cho Sandbox nếu đã có tài khoản merchant, và một đợt đo riêng cho SLA.

## Đối chiếu 8 ca sử dụng

| Ca sử dụng | Mã nguồn và hành vi | Kịch bản kiểm tra |
| --- | --- | --- |
| UC01. Tìm kiếm đa chiều | Web `/products` gọi `GET /api/v1/products/search`. MongoDB dùng Text Index, điều kiện khoảng giá và pipeline `$facet`. Bộ lọc theo mẫu danh mục và lô nhuộm có bộ đếm; API đọc cả danh mục con. | Chọn Len sợi, áp dụng lọc, chọn thành phần sợi và lô nhuộm, đổi giá và phân trang. Kiểm tra trường hợp tập kết quả rỗng. |
| UC02. Xem sản phẩm đa hình | Trang chi tiết hiển thị thuộc tính động, giá/tồn kho/lô theo biến thể và ba đánh giá nhúng dự phòng. | Thử một sản phẩm mỗi loại, chọn hai SKU với giá và tồn kho khác nhau. Xem mục thông số và đánh giá. |
| UC03. Giỏ và cá nhân hóa | Redis lưu giỏ theo phiên ngẫu nhiên hoặc ID thành viên. Mỗi dòng gộp theo sản phẩm, SKU và nội dung cá nhân hóa. | Tạo hai phiên, thêm cùng SKU với hai tên thêu, đăng nhập và kiểm tra đủ hai dòng. Thử tên 26 ký tự. |
| UC04. Checkout và snapshot | API `POST /orders/checkout`; MongoDB giữ giá nguyên VND, lô, thuộc tính custom và địa chỉ nhận hàng. Thành viên có sổ địa chỉ riêng. COD và VNPAY Sandbox dùng cùng snapshot. | Lưu địa chỉ, đặt và hủy COD. Với Sandbox, kiểm tra IPN sai chữ ký, sai số tiền, thanh toán thành công và IPN gửi lại. |
| UC05. Tiến độ chế tác | Timeline dùng `statusHistory` và thông tin thợ, ngày dự kiến, ảnh tiến độ. Quyền truy cập tách khách, thợ và quản trị. | Chạy đơn custom và đơn mua sẵn, thử bỏ bước trái phép, đọc timeline từ tài khoản đặt đơn. |
| UC06. Đánh giá có ảnh | Form tại lịch sử đơn. API kiểm tra chủ đơn đã hoàn thành. Giới hạn 3 ảnh JPG/PNG/WebP, mỗi ảnh tối đa 256 KB. Review riêng và subset 3 mục trong MongoDB. Voucher 10% chỉ dùng một lần và được hoàn lại nếu hủy đơn đủ điều kiện. | Gửi ảnh hợp lệ; thử người dùng khác, đơn chưa giao, ảnh sai loại và gửi trùng. Kiểm tra đánh giá và voucher ở lần mua sau. |
| UC07. Danh mục và mẫu thuộc tính | Admin `/categories` tạo danh mục, chọn cha và chỉnh mẫu. API sản phẩm kiểm tra giá trị theo mẫu. | Tạo hai cấp danh mục, lưu mẫu có trường bắt buộc, tạo sản phẩm thiếu trường rồi bổ sung và thử lại. |
| UC08. SKU, lô nhuộm và tồn kho | Admin sửa nhiều biến thể. Kho được trừ bằng một cập nhật có `$elemMatch` và `$inc` theo SKU. | Giảm một biến thể còn 1, đặt hai đơn song song, kiểm tra chỉ một thành công và biến thể khác giữ nguyên. |

## Cấu hình và chạy nghiệm thu

1. Cài dependency từ thư mục gốc bằng `npm.cmd ci` trên PowerShell hoặc `npm ci` trên Linux/macOS. Dùng `.env.example` làm mẫu môi trường.
2. Chạy `docker compose up -d --wait`. Kiểm tra bốn dịch vụ và cấu hình URL với `docker compose config --quiet`.
3. Chạy `npm.cmd run dev`. Mở web ở cổng 3000, admin ở cổng 3001 và kiểm tra `GET /api/v1/health/ready` ở cổng 4000.
4. Chạy `npm.cmd test -- --force`, `npm.cmd run typecheck -- --force`, `npm.cmd run build -- --force`, `node --test test/foundation-layout.test.mjs` và `npm.cmd run test:e2e -w @handmade/api`. Dùng cơ sở dữ liệu demo vì bộ e2e tạo tài khoản và đơn thử.
5. Chạy `node scripts/verify-foundation.mjs`. Xác nhận Redis trả TTL, log trả `storageEngine: cassandra` và gợi ý trả `sourceEngine: neo4j`. Ghi riêng kết quả fallback.
6. Để bật VNPAY Sandbox, đặt `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` và `VNPAY_RETURN_URL` của web. Đăng ký URL HTTPS công khai trỏ đến `/api/v1/orders/vnpay/ipn` với VNPAY. Dùng tài khoản và dữ liệu kiểm thử do VNPAY cấp, rồi đối chiếu trạng thái đơn trong MongoDB. [Tài liệu VNPAY PAY 2.1.0](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html)
7. Với môi trường production, đặt `JWT_SECRET` ngẫu nhiên từ 32 ký tự và khai báo `ADMIN_EMAIL` / `ADMIN_PASSWORD` riêng. Tạo tài khoản thợ từ màn hình admin `/orders`. Tài khoản demo dùng trong môi trường cục bộ.

## Các mục cần nghiệm thu riêng

- Dùng cụm thử nghiệm ba nút và một kỳ đo đã xác định để kiểm chứng mục tiêu uptime 99,99%. Đo riêng P99 truy vấn MongoDB dưới 5 ms và P99 API dưới 100 ms, ghi kích thước dữ liệu, tỷ lệ cache hit, mức đồng thời và thời lượng đo.
- Chạy giao dịch VNPAY Sandbox từ trình duyệt đến IPN qua URL công khai. Xác minh thực địa với merchant trước mọi giao dịch thật. Giao dịch đang chờ IPN cần đối soát trước khi giải phóng tồn kho.
- Đã bổ sung PDF và video hướng dẫn bằng chữ cho bốn bộ kit mẫu. Mở tab Thông số kỹ thuật của từng kit để xem. Liên kết do quản trị viên nhập được ưu tiên.
- Kết nối hãng vận chuyển để tự cập nhật trạng thái phát hàng. Bản demo dùng mã vận đơn và trạng thái cập nhật từ admin.
- Kiểm chứng khả năng khôi phục khi tiến trình bị dừng giữa các thao tác nhiều document. MongoDB hiện giữ kho nguyên tử theo SKU và ứng dụng hoàn kho khi nhận được lỗi lưu đơn.
- Chạy lại kịch bản đầu-cuối sau khi đổi cấu hình triển khai. Nếu dùng video làm bằng chứng, quay lại các phần bộ lọc, cây danh mục, thao tác thợ và gửi ảnh đánh giá của phiên bản này.
