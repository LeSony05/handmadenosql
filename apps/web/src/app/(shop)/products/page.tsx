import React from 'react';
import type { CategorySummary, PaginatedProducts } from '@handmade/shared-types';
import { ProductListQuerySchema } from '@handmade/shared-types';
import { CatalogEmptyState } from '@/features/catalog/catalog-empty-state';
import { ProductCard } from '@/features/catalog/product-card';
import { CatalogFilterShell } from '@/features/catalog/catalog-filter-shell';
import { CatalogFilterForm } from '@/features/catalog/catalog-filter-form';
import { fetchCategories, fetchProducts } from '@/features/catalog/catalog-api';

export const dynamic = 'force-dynamic';

export interface ProductsPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const resolvedParams = (await searchParams) ?? {};
  const { attribute, minPriceVnd, maxPriceVnd, ...params } = resolvedParams;
  const parsed = ProductListQuerySchema.safeParse({
    ...params,
    attribute: (typeof attribute === 'string' ? [attribute] : attribute)?.filter(Boolean),
    minPriceVnd: minPriceVnd || undefined,
    maxPriceVnd: maxPriceVnd || undefined,
    category: params.category || undefined,
    search: params.search || undefined,
    dyeLot: params.dyeLot || undefined,
    limit: 12,
  });
  const query = parsed.success ? parsed.data : null;
  let result: PaginatedProducts | null = null;
  let categories: CategorySummary[] = [];
  let highestPrice = 0;
  let loadError = parsed.success ? null : 'Bộ lọc hoặc khoảng giá không hợp lệ.';

  try {
    if (query) {
      const [productsResult, categoryResult, priceResult] = await Promise.all([
        fetchProducts(query, undefined, true),
        fetchCategories(),
        fetchProducts({ sort: 'price-desc', limit: 1 }).catch(() => null),
      ]);
      result = productsResult;
      categories = categoryResult;
      highestPrice = priceResult?.items[0]?.priceVnd ?? 0;
    }
  } catch {
    loadError = 'Không thể tải danh sách sản phẩm. Vui lòng thử lại.';
  }

  const paginationHref = (page: number) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(resolvedParams)) {
      for (const item of [value].flat()) {
        if (item) next.append(key, item);
      }
    }
    next.set('page', String(page));
    return `/products?${next}`;
  };
  const activeFilterCount = query ? [query.search, query.category, query.dyeLot,
    query.minPriceVnd, query.maxPriceVnd, ...(query.attribute ?? []),
    query.sort !== 'popular' ? query.sort : undefined].filter((value) => value !== undefined && value !== '').length : 0;
  const priceCeiling = Math.ceil(Math.max(highestPrice, query?.minPriceVnd ?? 0,
    query?.maxPriceVnd ?? 0, ...((result?.items ?? []).map((product) => product.priceVnd)), 5_000_000) / 1_000_000) * 1_000_000;

  return (
    <div className="catalog-page">
      <div className="page-hero catalog-page-hero">
        <div className="container catalog-hero-inner">
          <div className="catalog-hero-copy">
            <div className="breadcrumbs">
              <a href="/">Trang chủ</a>
              <span>/</span>
              <span>Sản phẩm</span>
            </div>
            <h1>Len, kit và đồ móc tay</h1>
            <p>Chọn chất liệu, bảng màu và dụng cụ cho dự án tiếp theo của bạn.</p>
            <nav className="catalog-hero-categories" aria-label="Danh mục sản phẩm">
              <a href="/products?category=len-soi">Len sợi</a>
              <a href="/products?category=bo-kit-diy">Bộ kit DIY</a>
              <a href="/products?category=handmade">Handmade</a>
              <a href="/products?category=dung-cu">Dụng cụ</a>
            </nav>
          </div>
          <div className="catalog-hero-photo">
            <img src="/images/products/reference/merino-yarn.jpg"
              alt="Những cuộn len nhiều màu đặt trên bàn gỗ" loading="eager" />
            <span>Ảnh chụp tham khảo</span>
          </div>
        </div>
      </div>

      {loadError ? (
        <div className="container section">
          <CatalogEmptyState
            title={loadError}
          />
          <a href="/products">Về danh sách sản phẩm</a>
        </div>
      ) : query && result ? (
        <div className="container shop-layout">
          <CatalogFilterShell activeCount={activeFilterCount}>
            <CatalogFilterForm key={JSON.stringify(query)} categories={categories} facets={result.facets ?? []}
              query={query} priceCeiling={priceCeiling} />
          </CatalogFilterShell>
          <section className="shop-products">
            <div className="shop-toolbar">
              <span>{result.total} sản phẩm</span>
              {result.items.some((product) => product.imageUrl?.startsWith('/images/products/')) &&
                <span className="catalog-image-note">Ảnh sản phẩm mang tính minh họa</span>}
            </div>
            {result.items.length ? (
              <div className="product-grid">
                {result.items.map((product) => <ProductCard key={product.id} product={product} />)}
              </div>
            ) : <CatalogEmptyState />}
            {result.totalPages > 1 && (
              <nav className="shop-toolbar" aria-label="Phân trang sản phẩm">
                {result.page > 1 && <a href={paginationHref(result.page - 1)}>Trang trước</a>}
                <span>Trang {result.page} / {result.totalPages}</span>
                {result.page < result.totalPages && <a href={paginationHref(result.page + 1)}>Trang sau</a>}
              </nav>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
