'use client';

import { useEffect, useRef, useState } from 'react';
import { clearMemberSession, getMemberSession } from '../commerce/storefront-session';

export function AccountLink() {
  const [name, setName] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      const session = getMemberSession();
      setName(session?.user.role === 'customer' ? session.user.fullName : null);
    };
    update();
    window.addEventListener('focus', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('storage', update);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  if (!name) return (
    <a className="btn btn-outline btn-sm account-link" href="/login?next=%2Faccount" aria-label="Đăng nhập hoặc đăng ký">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
        <circle cx="12" cy="8" r="4" /><path d="M4 20c1.6-3.8 5-6 8-6s6.4 2.2 8 6" />
      </svg>
      <span>Tài khoản</span>
    </a>
  );

  return <div className="account-menu" ref={menuRef}>
    <button type="button" className="account-menu-trigger" aria-label={`Tài khoản của ${name}`}
      aria-expanded={open} aria-controls="account-dropdown" onClick={() => setOpen((value) => !value)}>
      <span className="account-avatar" aria-hidden="true">{name.trim().charAt(0).toLocaleUpperCase('vi-VN')}</span>
      <span className="account-menu-name">{name}</span>
      <svg className="account-menu-chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    {open && <nav className="account-dropdown" id="account-dropdown" aria-label="Menu tài khoản">
      <a href="/account" onClick={() => setOpen(false)}>Tài khoản của tôi</a>
      <a href="/account?tab=orders" onClick={() => setOpen(false)}>Đơn mua</a>
      <button type="button" onClick={() => {
        clearMemberSession();
        setName(null);
        setOpen(false);
        window.location.assign('/');
      }}>Đăng xuất</button>
    </nav>}
  </div>;
}
