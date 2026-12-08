import type { Metadata } from 'next';
import React from 'react';
import { AdminShell } from '@/features/admin-shell';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mây Admin — Quản trị cửa hàng Mây & Len',
  description: 'Quản lý sản phẩm, đơn hàng, khách hàng và vận hành cửa hàng Mây & Len.',
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  const webUrl = process.env.WEB_PUBLIC_URL ?? 'http://localhost:3000';
  return <html lang="vi"><body><AdminShell webUrl={webUrl}>{children}</AdminShell></body></html>;
}
