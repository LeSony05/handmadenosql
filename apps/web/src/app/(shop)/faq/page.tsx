import React from 'react';
const faq = [
  ['Chọn len thế nào?', 'Chọn theo độ dày sợi và kích thước kim ghi trong mô tả. Nếu chưa chắc, hãy gửi yêu cầu qua trang liên hệ.'],
  ['Vì sao cần cùng lô nhuộm?', 'Hai lô nhuộm có thể chênh màu nhẹ. Chọn cùng dye lot khi mua len cho một dự án.'],
  ['Đồ handmade làm trong bao lâu?', 'Thời gian dự kiến hiển thị ở giỏ hàng và xác nhận đơn; sản phẩm cá nhân hóa có thể cần nhiều ngày hơn.'],
  ['Bảo quản thế nào?', 'Giặt tay nhẹ bằng nước mát, phơi ngang trong bóng râm và xem hướng dẫn riêng của sản phẩm.'],
  ['Thanh toán ra sao?', 'Bạn có thể chọn COD hoặc VNPAY khi cửa hàng đã bật cổng thanh toán.'],
  ['Đổi trả thế nào?', 'Xem chính sách đổi trả và gửi yêu cầu trong tài khoản hoặc qua trang liên hệ.'],
];
export default function FaqPage() { return <div className="container" style={{ maxWidth: 820, padding: '48px 20px' }}><h1>Câu hỏi thường gặp</h1>{faq.map(([question, answer]) => <details key={question} style={{ padding: 16, borderBottom: '1px solid #ddd' }}><summary><strong>{question}</strong></summary><p>{answer}</p></details>)}</div>; }
