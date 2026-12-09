# Ảnh sản phẩm mẫu

Danh mục có 20 sản phẩm mẫu. Đã tải 14 ảnh chụp tham khảo có nguồn từ Unsplash và gắn cho 17 sản phẩm theo nhóm hàng. Danh sách ảnh, tác giả, liên kết nguồn và sản phẩm sử dụng nằm trong [product-photo-manifest.json](product-photo-manifest.json). [Giấy phép Unsplash](https://unsplash.com/license) cho phép sử dụng ảnh trong website thương mại.

Đây là ảnh chụp thật của vật liệu hoặc đồ thủ công **tham khảo**, không phải ảnh của chính hàng Mây & Len. Web hiển thị nhãn “Ảnh minh họa” với ảnh mẫu. Không dùng màu sắc, kiểu dáng hoặc phụ kiện trong ảnh để cam kết sản phẩm giao thực tế.

Ba sản phẩm chưa có ảnh chụp tham khảo đủ sát: `bo-kit-moc-gau-bo`, `len-mohair-to-tam-kem`, `bo-kit-moc-moc-khoa-meo-beo`. Chúng tiếp tục dùng ảnh minh họa cũ. Trước khi mở bán, chụp ảnh thật của từng SKU và tải lên qua Admin, gồm ảnh chính, mặt sau, cận chất liệu và ảnh toàn bộ thành phần bộ kit. Ảnh tải qua Admin sẽ không bị công cụ đồng bộ ảnh mẫu ghi đè.

Để cập nhật MongoDB cục bộ sau khi đổi danh mục mẫu, chạy `node --env-file=.env scripts/sync-reference-product-photos.mjs`. Công cụ chỉ thay ảnh khi sản phẩm vẫn trỏ đến ảnh mẫu cũ trong bản seed ban đầu; ảnh do Admin đã cập nhật được giữ nguyên.
