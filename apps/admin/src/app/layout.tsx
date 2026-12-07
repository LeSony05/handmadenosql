import type { Metadata } from 'next';
import React from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mây Admin — Bảng điều phối Handmade NoSQL',
  description: 'Quản trị danh mục, sản phẩm, xưởng chế tác, khuyến mãi, RBAC và giám sát 4 CSDL NoSQL.',
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  const webUrl = process.env.WEB_PUBLIC_URL ?? 'http://localhost:3000';
  return (
    <html lang="vi">
      <body>
        <div className="admin-shell">
          <aside className="admin-sidebar">
            <a className="logo" href="/">
              <span className="logo-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M5.5 9.5c4.5 1 8.5 3.5 11.5 7.5M8.5 4.2c1.5 4.5 2 9.5 1 15.2" />
                </svg>
              </span>
              <span>Mây Admin</span>
            </a>

            <nav className="admin-nav" aria-label="Điều hướng quản trị">
              <a className="admin-link" href="/">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="3" width="7" height="9" rx="1.5" />
                  <rect x="14" y="3" width="7" height="5" rx="1.5" />
                  <rect x="14" y="12" width="7" height="9" rx="1.5" />
                  <rect x="3" y="16" width="7" height="5" rx="1.5" />
                </svg>
                <span>Tổng quan</span>
              </a>
              <a className="admin-link" href="/products">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
                </svg>
                <span>Sản phẩm &amp; Kho</span>
              </a>
              <a className="admin-link" href="/categories">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M4 6h16M4 12h16M4 18h10" />
                </svg>
                <span>Danh mục</span>
              </a>
              <a className="admin-link" href="/orders">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="4" width="6" height="16" rx="1.5" />
                  <rect x="10.5" y="4" width="5" height="11" rx="1.5" />
                  <rect x="17" y="4" width="4" height="14" rx="1.5" />
                </svg>
                <span>Đơn hàng &amp; Kanban</span>
              </a>
              <a className="admin-link" href="/returns">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M4 8h12a4 4 0 0 1 0 8H8m-4-8 4-4M4 8l4 4" />
                </svg>
                <span>Đổi trả &amp; Hoàn tiền</span>
              </a>
              <a className="admin-link" href="/support"><span>Phiếu hỗ trợ</span></a>
              <a className="admin-link" href="/marketing">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z" />
                  <circle cx="7" cy="7" r="1.5" />
                </svg>
                <span>Khuyến mãi &amp; Flash Sale</span>
              </a>
              <a className="admin-link" href="/customers">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="9" cy="8" r="3.5" />
                  <path d="M2 20c1.2-3.2 4-5 7-5s5.8 1.8 7 5" />
                  <circle cx="17" cy="9" r="2.5" />
                  <path d="M17 15c2.2 0 4.2 1.2 5 3.5" />
                </svg>
                <span>Khách hàng &amp; RBAC</span>
              </a>
              <a className="admin-link" href="/nosql-lab">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <ellipse cx="12" cy="5" rx="8" ry="3" />
                  <path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
                </svg>
                <span>Trung tâm 4 CSDL</span>
              </a>
            </nav>

            <div className="admin-sidebar-footer">
              <a
                className="admin-link"
                href={webUrl}
                target="_blank"
                rel="noreferrer"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" />
                </svg>
                <span>Mở Website Khách hàng</span>
              </a>
            </div>
          </aside>
          <main className="admin-main">{children}</main>
        </div>
      </body>
    </html>
  );
}
