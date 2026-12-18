import type { Metadata } from 'next';
import React from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Mây & Len — Cửa hàng Len sợi & Đồ thủ công Đà Lạt',
  description:
    'Khám phá len sợi, bộ kit DIY và quà tặng đan móc thủ công tại Mây & Len Đà Lạt.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
