'use client';

import React, { useMemo, useState } from 'react';
import type {
  CategorySummary,
  ProductSort,
  ProductSummary,
} from '@handmade/shared-types';
import { CatalogEmptyState } from './catalog-empty-state';
import { ProductCard } from './product-card';

export interface ProductGridQueryState {
  category?: string;
  search?: string;
  sort: ProductSort;
}

export interface ProductGridProps {
  products: ProductSummary[];
  categories: CategorySummary[];
  initialCategory?: string;
  initialSearch?: string;
  initialSort?: ProductSort;
  onQueryChange?: (query: ProductGridQueryState) => void;
}

export function ProductGrid({
  products,
  categories,
  initialCategory = '',
  initialSearch = '',
  initialSort = 'popular',
  onQueryChange,
}: ProductGridProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [searchTerm, setSearchTerm] = useState<string>(initialSearch);
  const [sort, setSort] = useState<ProductSort>(initialSort);

  function notify(nextCategory: string, nextSearch: string, nextSort: ProductSort) {
    onQueryChange?.({
      category: nextCategory || undefined,
      search: nextSearch.trim() || undefined,
      sort: nextSort,
    });
  }

  const visibleProducts = useMemo(() => {
    const filtered = products.filter((product) => {
      if (selectedCategory && product.categorySlug !== selectedCategory) {
        return false;
      }
      if (searchTerm.trim()) {
        const needle = searchTerm.trim().toLowerCase();
        const inName = product.name.toLowerCase().includes(needle);
        const inCode = product.code.toLowerCase().includes(needle);
        const inCat = product.categoryName.toLowerCase().includes(needle);
        if (!inName && !inCode && !inCat) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sort === 'price-asc') return a.priceVnd - b.priceVnd;
      if (sort === 'price-desc') return b.priceVnd - a.priceVnd;
      if (sort === 'newest') return b.code.localeCompare(a.code);
      return b.ratingCount - a.ratingCount;
    });
  }, [products, selectedCategory, searchTerm, sort]);

  function handleReset() {
    setSelectedCategory('');
    setSearchTerm('');
    setSort('popular');
    notify('', '', 'popular');
  }

  return (
    <div className="container shop-layout">
      <aside className="filter-panel" aria-label="Bộ lọc sản phẩm">
        <div className="filter-group">
          <h3>Tìm kiếm</h3>
          <input
            type="search"
            aria-label="Tìm kiếm sản phẩm"
            placeholder="Tên len, bộ kit, mã..."
            value={searchTerm}
            onChange={(event) => {
              const next = event.target.value;
              setSearchTerm(next);
              notify(selectedCategory, next, sort);
            }}
            style={{
              width: '100%',
              minHeight: '42px',
              padding: '0 12px',
              borderRadius: '12px',
              border: '1px solid var(--line)',
              background: 'white',
            }}
          />
        </div>
        <div className="filter-group">
          <h3>Danh mục</h3>
          <label className="check-row">
            <input
              type="radio"
              name="catalog-category"
              checked={selectedCategory === ''}
              onChange={() => {
                setSelectedCategory('');
                notify('', searchTerm, sort);
              }}
            />
            Tất cả sản phẩm
          </label>
          {categories.map((category) => (
            <label key={category.slug} className="check-row">
              <input
                type="radio"
                name="catalog-category"
                checked={selectedCategory === category.slug}
                onChange={() => {
                  setSelectedCategory(category.slug);
                  notify(category.slug, searchTerm, sort);
                }}
              />
              {category.name}
            </label>
          ))}
        </div>
      </aside>

      <div className="shop-products">
        <div className="shop-toolbar">
          <span className="muted">
            <strong id="product-count">{visibleProducts.length}</strong> sản phẩm
          </span>
          <select
            aria-label="Sắp xếp sản phẩm"
            value={sort}
            onChange={(event) => {
              const nextSort = event.target.value as ProductSort;
              setSort(nextSort);
              notify(selectedCategory, searchTerm, nextSort);
            }}
          >
            <option value="popular">Nổi bật nhất</option>
            <option value="price-asc">Giá thấp đến cao</option>
            <option value="price-desc">Giá cao đến thấp</option>
            <option value="newest">Mới nhất</option>
          </select>
        </div>

        {visibleProducts.length === 0 ? (
          <CatalogEmptyState onReset={handleReset} />
        ) : (
          <div className="product-grid" id="shop-grid">
            {visibleProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
