import React from 'react';
import type { CategorySummary, PaginatedProducts } from '@handmade/shared-types';
import { ProductListQuerySchema } from '@handmade/shared-types';
import { CatalogEmptyState } from '@/features/catalog/catalog-empty-state';
import { ProductCard } from '@/features/catalog/product-card';
import { CatalogFilterShell } from '@/features/catalog/catalog-filter-shell';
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
  let loadError = parsed.success ? null : 'Bộ lọc hoặc khoảng giá không hợp lệ.';

  try {
    if (query) {
      [result, categories] = await Promise.all([
        fetchProducts(query, undefined, true),
        fetchCategories(),
      ]);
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
            <h1>Góc nguyên liệu xinh</h1>
            <p>Chọn len sợi, bộ kit, dụng cụ hoặc món quà đan móc cho ý tưởng của bạn.</p>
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
          <form className="filter-panel" action="/products" aria-label="Bộ lọc sản phẩm">
            <div className="field">
              <label htmlFor="catalog-search">Tìm kiếm</label>
              <input id="catalog-search" name="search" type="search" defaultValue={query.search} />
            </div>
            <div className="field">
              <label htmlFor="catalog-category">Danh mục</label>
              <select id="catalog-category" name="category" defaultValue={query.category ?? ''}>
                <option value="">Tất cả sản phẩm</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.slug}>
                    {[...(category.ancestors ?? []).map((ancestor) => ancestor.name), category.name].join(' / ')}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="catalog-min-price">Giá từ (₫)</label>
              <input id="catalog-min-price" name="minPriceVnd" type="number" min="0" defaultValue={query.minPriceVnd} />
            </div>
            <div className="field">
              <label htmlFor="catalog-max-price">Giá đến (₫)</label>
              <input id="catalog-max-price" name="maxPriceVnd" type="number" min="0" defaultValue={query.maxPriceVnd} />
            </div>
            {result.facets?.map(({ key, label, options }) => {
              const isDyeLot = key === 'dyeLot';
              const selected = isDyeLot
                ? query.dyeLot
                : query.attribute?.find((value) => value.startsWith(`${key}:`))?.slice(key.length + 1);
              const choices = selected && !options.some(({ value }) => value === selected)
                ? [{ value: selected, count: 0 }, ...options]
                : options;
              if (!choices.length) return null;
              const optionValue = (value: string) => isDyeLot ? value : `${key}:${value}`;
              return (
                <div className="field" key={key}>
                  <label htmlFor={`facet-${key}`}>{label}</label>
                  <select
                    id={`facet-${key}`}
                    name={isDyeLot ? 'dyeLot' : 'attribute'}
                    defaultValue={selected ? optionValue(selected) : ''}
                  >
                    <option value="">Tất cả</option>
                    {choices.map(({ value, count }) => (
                      <option key={value} value={optionValue(value)}>{value} ({count})</option>
                    ))}
                  </select>
                </div>
              );
            })}
            <div className="field">
              <label htmlFor="catalog-sort">Sắp xếp</label>
              <select id="catalog-sort" name="sort" defaultValue={query.sort}>
                <option value="popular">Nổi bật nhất</option>
                <option value="price-asc">Giá thấp đến cao</option>
                <option value="price-desc">Giá cao đến thấp</option>
                <option value="newest">Mới nhất</option>
              </select>
            </div>
            <button className="btn btn-primary" type="submit">Áp dụng bộ lọc</button>
            <a href="/products">Xóa bộ lọc</a>
          </form>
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
