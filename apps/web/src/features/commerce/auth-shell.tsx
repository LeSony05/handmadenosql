import React from 'react';

export function AuthShell({ mode, loginMode = 'password', emailCodeSent = false, children }: {
  mode: 'login' | 'register'; loginMode?: 'password' | 'email'; emailCodeSent?: boolean; children: React.ReactNode;
}) {
  const registering = mode === 'register';
  return (
    <div className={`auth-split auth-split--${mode}`}>
      <aside className="auth-visual">
        <a className="auth-back" href="/">← Về cửa hàng</a>
        <div className="auth-visual-copy">
          <span className="auth-visual-brand">Mây &amp; Len · Đà Lạt</span>
          <p className="auth-visual-kicker">SỢI LEN, CHUYỆN NHỎ, NIỀM VUI TO</p>
          <h1>{registering ? 'Bắt đầu câu chuyện đan móc của bạn.' : 'Chào mừng bạn trở lại với Mây & Len.'}</h1>
          <p>{registering
            ? 'Tạo tài khoản để lưu lựa chọn yêu thích, theo dõi đơn hàng và tìm cảm hứng cho món đồ thủ công tiếp theo.'
            : 'Đăng nhập để tiếp tục chọn màu len, thêm món bạn thích vào giỏ và theo dõi đơn hàng của mình.'}</p>
          <div className="auth-visual-points">
            <span>Len sợi chọn lọc</span><span>Bộ kit dễ bắt đầu</span><span>Quà tặng làm bằng tay</span>
          </div>
        </div>
        <span className="auth-photo-note">Ảnh chụp tham khảo</span>
      </aside>
      <div className="auth-form-side">
        <a className="auth-mobile-back" href="/">← Về cửa hàng</a>
        <div className="auth-form-card">
          <a className="auth-form-brand" href="/" aria-label="Mây và Len - Trang chủ">
            <span className="logo-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <circle cx="12" cy="12" r="9" />
                <path d="M5.5 9.5c4.5 1 8.5 3.5 11.5 7.5M8.5 4.2c1.5 4.5 2 9.5 1 15.2M15.5 4.2c-2 4-5.5 7-10.5 8.5" />
              </svg>
            </span>
            Mây &amp; Len
          </a>
          <span className="auth-form-eyebrow">{registering ? 'TẠO TÀI KHOẢN' : 'TÀI KHOẢN CỦA BẠN'}</span>
          <h2>{registering ? 'Đăng ký tài khoản' : loginMode === 'email' ? 'Đăng nhập bằng email' : 'Đăng nhập'}</h2>
          <p className="auth-form-description">{registering
            ? 'Tham gia cùng Mây & Len để mua sắm và lưu lại những dự án bạn yêu thích.'
            : loginMode === 'email' ? emailCodeSent ? 'Nhập mã 6 số được gửi đến email của bạn để tiếp tục.' : 'Nhập email để nhận mã đăng nhập 6 số.'
            : 'Nhập email và mật khẩu để tiếp tục mua sắm.'}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
