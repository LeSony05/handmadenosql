import React from 'react';
import type { ProductSummary } from '@handmade/shared-types';
import { fetchProducts } from '@/features/catalog/catalog-api';
import { YarnPaletteStudio } from '@/features/studio/yarn-palette-studio';

export const dynamic = 'force-dynamic';

export default async function StudioPage() {
  let products: ProductSummary[] = [];
  try {
    const res = await fetchProducts({ limit: 48 });
    products = res.items;
  } catch {
    products = [];
  }

  return (
    <>
      <div className="page-hero">
        <div className="container">
          <div className="breadcrumbs">
            <a href="/">Trang chủ</a>
            <span>/</span>
            <span>Xưởng phối len</span>
          </div>
          <h1>Xưởng Phối Len &amp; Tính Cuộn Tự Động</h1>
          <p>
            Chọn dự án thủ công, phối bảng màu trực quan và để hệ thống tự tính số cuộn len đồng bộ
            mã lô nhuộm (Dye Lot), rồi thêm trọn bộ vào giỏ hàng Redis chỉ với 1 lần bấm.
          </p>
        </div>
      </div>
      <YarnPaletteStudio products={products} />
    </>
  );
}
