import type { Metadata } from 'next';
import React from 'react';
import { HeaderSearch } from '@/features/layout/header-search';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mây & Len — Cửa hàng Len sợi & Đồ thủ công Đà Lạt',
  description:
    'Len sợi tuyển chọn, bộ kit DIY và sản phẩm đan móc thủ công Đà Lạt — vận hành trên kiến trúc đa cơ sở dữ liệu NoSQL.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>
        <a className="skip-link" href="#main-content">
          Bỏ qua đến nội dung chính
        </a>

        <div className="announcement">
          <span>
            Miễn phí vận chuyển đơn từ <strong>499.000đ</strong>
          </span>
          <span className="desktop-only" aria-hidden="true">•</span>
          <span className="desktop-only">
            Nhập mã <strong style={{ marginInline: '4px' }}>MAYLEN10</strong> giảm 10% • Cam kết đồng bộ mã lô nhuộm
          </span>
        </div>

        <header className="site-header">
          <div className="container nav" style={{ gap: '18px' }}>
            <a className="logo" href="/" aria-label="Mây và Len - Trang chủ">
              <span className="logo-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M5.5 9.5c4.5 1 8.5 3.5 11.5 7.5M8.5 4.2c1.5 4.5 2 9.5 1 15.2M15.5 4.2c-2 4-5.5 7-10.5 8.5" />
                </svg>
              </span>
              <span>Mây &amp; Len</span>
            </a>

            <nav className="nav-links" aria-label="Điều hướng chính">
              <a className="nav-link" href="/">
                Trang chủ
              </a>
              <a className="nav-link" href="/products">
                Sản phẩm
              </a>
              <a className="nav-link" href="/studio">
                Xưởng phối len
              </a>
              <a className="nav-link" href="/#flash-sale">
                Flash Sale
              </a>
              <a className="nav-link" href="/orders/track">
                Tra cứu đơn
              </a>
            </nav>

            <div className="nav-actions">
              <div className="desktop-only">
                <HeaderSearch />
              </div>
              <a className="btn btn-outline btn-sm" href="/account" aria-label="Tài khoản và Yêu thích">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c1.6-3.8 5-6 8-6s6.4 2.2 8 6" />
                </svg>
                Tài khoản
              </a>
              <a className="btn btn-primary btn-sm" href="/cart" aria-label="Giỏ hàng">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="9" cy="20" r="1.5" />
                  <circle cx="18" cy="20" r="1.5" />
                  <path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.8a1 1 0 0 0 1-.8L21 8H7" />
                </svg>
                Giỏ hàng
              </a>
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1}>
          {children}
        </main>

        <footer className="site-footer">
          <div className="container">
            <div className="footer-grid">
              <div className="footer-brand">
                <a className="logo" href="/">
                  <span className="logo-mark" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M5.5 9.5c4.5 1 8.5 3.5 11.5 7.5M8.5 4.2c1.5 4.5 2 9.5 1 15.2" />
                    </svg>
                  </span>
                  <span>Mây &amp; Len</span>
                </a>
                <p>
                  Len sợi chọn lọc, bộ kit tự đan và đồ thủ công Đà Lạt được hoàn thiện tỉ mỉ theo
                  từng đơn đặt hàng.
                </p>
              </div>
              <div className="footer-col">
                <h3>Danh mục</h3>
                <a href="/products?category=len-soi">Len sợi</a>
                <a href="/products?category=bo-kit-diy">Bộ kit DIY</a>
                <a href="/products?category=handmade">Đồ handmade</a>
                <a href="/products?category=dung-cu">Dụng cụ đan móc</a>
              </div>
              <div className="footer-col">
                <h3>Khách hàng</h3>
                <a href="/studio">Xưởng phối len tự động</a>
                <a href="/orders/track">Tra cứu tiến độ đơn hàng</a>
                <a href="/account">Tài khoản &amp; Yêu thích</a>
                <a href="/faq">Câu hỏi thường gặp</a>
                <a href="/contact">Liên hệ / Khiếu nại</a>
                <a href="/policies/shipping">Chính sách giao hàng</a>
                <a href="/policies/returns">Đổi trả &amp; hoàn tiền</a>
                <a href="/policies/privacy">Bảo mật &amp; điều khoản</a>
              </div>
              <div className="footer-col">
                <h3>Liên hệ</h3>
                <a href="/products">24 Trần Phú, Đà Lạt</a>
                <a href="mailto:hello@mayvalen.vn">hello@mayvalen.vn</a>
              </div>
            </div>
            <div className="footer-bottom">
              <span>© 2026 Mây &amp; Len — Nhóm 26 HUIT.</span>
              <span>Len sợi &amp; quà tặng thủ công từ Đà Lạt</span>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
