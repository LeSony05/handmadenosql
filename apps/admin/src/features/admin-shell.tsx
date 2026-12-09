'use client';

import React, { useEffect, useState } from 'react';
import type { AuthSession } from '@handmade/shared-types';
import { clearAdminSession, getAdminSession } from './admin-session';

type IconName = 'dashboard' | 'box' | 'category' | 'orders' | 'delivery' | 'returns' | 'support' | 'marketing' | 'users' | 'database' | 'menu' | 'close' | 'collapse' | 'expand' | 'external' | 'logout';

const navigation: Array<{ href: string; label: string; icon: IconName }> = [
  { href: '/', label: 'Tổng quan', icon: 'dashboard' },
  { href: '/products', label: 'Sản phẩm & Kho', icon: 'box' },
  { href: '/categories', label: 'Danh mục', icon: 'category' },
  { href: '/orders', label: 'Đơn hàng & Kanban', icon: 'orders' },
  { href: '/delivery', label: 'Bộ phận giao hàng', icon: 'delivery' },
  { href: '/returns', label: 'Đổi trả & Hoàn tiền', icon: 'returns' },
  { href: '/support', label: 'Phiếu hỗ trợ', icon: 'support' },
  { href: '/marketing', label: 'Khuyến mãi & Flash Sale', icon: 'marketing' },
  { href: '/customers', label: 'Khách hàng & Phân quyền', icon: 'users' },
  { href: '/nosql-lab', label: 'Trung tâm 4 CSDL', icon: 'database' },
];

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    dashboard: <><rect x="3" y="3" width="7" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/></>,
    box: <><path d="m3 7 9-5 9 5v10l-9 5-9-5V7Z"/><path d="m3 7 9 5 9-5M12 12v10"/></>,
    category: <path d="M4 6h16M4 12h16M4 18h10"/>,
    orders: <><rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="11" rx="1"/><rect x="17" y="4" width="4" height="14" rx="1"/></>,
    delivery: <><path d="M3 7h11v10H3zM14 10h4l3 4v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    returns: <path d="M4 8h12a4 4 0 0 1 0 8H8m-4-8 4-4M4 8l4 4"/>,
    support: <><path d="M4 5h16v11H8l-4 4V5Z"/><path d="M8 9h8M8 12h5"/></>,
    marketing: <><path d="M20 13 13 20a2 2 0 0 1-3 0l-8-8V2h10l8 8a2 2 0 0 1 0 3Z"/><circle cx="7" cy="7" r="1.5"/></>,
    users: <><circle cx="9" cy="8" r="3"/><path d="M2 20c1-3 4-5 7-5s6 2 7 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 15c2.5 0 4.5 1 5 4"/></>,
    database: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 2 4 3 8 3s8-1 8-3V5M4 11v6c0 2 4 3 8 3s8-1 8-3v-6"/></>,
    menu: <path d="M4 6h16M4 12h16M4 18h16"/>,
    close: <path d="M5 5l14 14M19 5 5 19"/>,
    collapse: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-12-4 4 4 4"/></>,
    expand: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m4 4 4-4-4-4"/></>,
    external: <><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/></>,
    logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M13 7l5 5-5 5M8 12h10"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export function AdminShell({ children, webUrl }: { children: React.ReactNode; webUrl: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pathname, setPathname] = useState('/');
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    setPathname(window.location.pathname);
    const syncSession = () => setSession(getAdminSession());
    syncSession();
    window.addEventListener('admin-session-changed', syncSession);
    return () => window.removeEventListener('admin-session-changed', syncSession);
  }, []);

  function logout() {
    clearAdminSession();
    setSession(null);
    window.location.assign('/');
  }

  function sidebar(mobile: boolean) {
    return <aside className={`admin-sidebar ${mobile ? 'admin-sidebar-mobile' : 'admin-sidebar-desktop'} ${collapsed && !mobile ? 'is-collapsed' : ''}`} aria-label="Menu quản trị">
      <div className="admin-brand-row">
        <a className="admin-brand" href="/" aria-label="Mây Admin - Tổng quan">
          <span className="admin-brand-mark" aria-hidden="true">✳</span>
          {(!collapsed || mobile) && <span className="admin-brand-copy"><strong>Mây <em>Admin</em></strong><small>QUẢN TRỊ CỬA HÀNG</small></span>}
        </a>
        {mobile && <button className="admin-icon-button" type="button" onClick={() => setMobileOpen(false)} aria-label="Đóng menu"><Icon name="close" /></button>}
      </div>
      <nav className="admin-nav" aria-label="Điều hướng quản trị">
        {(!collapsed || mobile) && <p className="admin-nav-caption">CHỨC NĂNG QUẢN LÝ</p>}
        {navigation.filter((item) => session?.user.role !== 'delivery' || item.href === '/delivery').map((item) => <a key={item.href} href={item.href} title={collapsed && !mobile ? item.label : undefined}
          aria-current={pathname === item.href ? 'page' : undefined}
          className={`admin-link ${pathname === item.href ? 'active' : ''}`}
          onClick={() => setMobileOpen(false)}>
          <Icon name={item.icon} />{(!collapsed || mobile) && <span>{item.label}</span>}
        </a>)}
      </nav>
      <div className="admin-sidebar-footer"><a className="admin-link admin-external" href={webUrl} target="_blank" rel="noreferrer" title={collapsed && !mobile ? 'Mở Website Khách hàng' : undefined}>
        <Icon name="external" />{(!collapsed || mobile) && <span>Mở Website Khách hàng</span>}
      </a></div>
    </aside>;
  }

  return <div className={`admin-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    {sidebar(false)}
    {mobileOpen && <button type="button" className="admin-drawer-backdrop" aria-label="Đóng menu quản trị" onClick={() => setMobileOpen(false)} />}
    {mobileOpen && sidebar(true)}
    <div className="admin-workspace">
      <header className="admin-topbar">
        <div className="admin-topbar-left">
          <button className="admin-icon-button admin-mobile-toggle" type="button" aria-label="Mở menu quản trị" onClick={() => setMobileOpen(true)}><Icon name="menu" /></button>
          <button className="admin-icon-button admin-desktop-toggle" type="button" aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'} onClick={() => setCollapsed((value) => !value)}><Icon name={collapsed ? 'expand' : 'collapse'} /></button>
          <span className="admin-topbar-title">Hệ thống quản trị <strong>Mây &amp; <em>Len</em></strong></span>
        </div>
        <div className="admin-topbar-right">
          <span className="admin-profile"><span className="admin-avatar">{session?.user.fullName?.charAt(0).toUpperCase() || 'A'}</span><span className="admin-profile-copy"><strong>{session?.user.fullName || 'Quản trị viên'}</strong><small>{session?.user.role === 'artisan' ? 'Thợ thủ công' : session?.user.role === 'delivery' ? 'Nhân viên giao hàng' : 'Quản trị viên'}</small></span></span>
          {session && <button className="admin-icon-button admin-logout" type="button" aria-label="Đăng xuất" title="Đăng xuất" onClick={logout}><Icon name="logout" /></button>}
        </div>
      </header>
      <main className="admin-main">{children}</main>
    </div>
  </div>;
}
