import React from 'react';
import type { ProductSummary, StudioProject } from '@handmade/shared-types';
import { fetchProducts } from '@/features/catalog/catalog-api';
import { YarnPaletteStudio } from '@/features/studio/yarn-palette-studio';

export const dynamic = 'force-dynamic';

export default async function StudioPage() {
  let products: ProductSummary[] = [];
  let projects: StudioProject[] = [];
  try {
    const res = await fetchProducts({ limit: 48 });
    products = res.items;
    for (let page = 2; page <= res.totalPages; page++) {
      const next = await fetchProducts({ limit: 48, page });
      products.push(...next.items);
    }
  } catch {
    products = [];
  }
  try {
    const api = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';
    const response = await fetch(`${api}/studio-projects`, { cache: 'no-store' });
    if (response.ok) projects = ((await response.json()) as { items: StudioProject[] }).items;
  } catch {
    projects = [];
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
          <h1>Xưởng phối len</h1>
          <p>
            Thử phối màu cho món bạn muốn đan hoặc móc. Chọn mẫu và kích cỡ để xem cần khoảng bao nhiêu cuộn len, giá nguyên liệu rồi thêm các cuộn đã chọn vào giỏ.
          </p>
        </div>
      </div>
      {projects.length ? <YarnPaletteStudio products={products} projects={projects} />
        : <div className="container section"><div className="surface" style={{ padding: 24 }}>
          Chưa có mẫu phối len đang mở. Vui lòng quay lại sau.
        </div></div>}
    </>
  );
}
