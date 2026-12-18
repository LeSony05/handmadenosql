import React from 'react';
import './auth.css';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main-content">Bỏ qua đến biểu mẫu</a>
      <main id="main-content" tabIndex={-1}>{children}</main>
    </>
  );
}
