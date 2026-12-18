'use client';

import React, { useEffect, useRef, useState } from 'react';
import { formatVnd, type CatalogFacet, type CategorySummary, type ProductListQuery } from '@handmade/shared-types';

interface CatalogFilterFormProps {
  categories: CategorySummary[];
  facets: CatalogFacet[];
  query: ProductListQuery;
  priceCeiling: number;
}

export function CatalogFilterForm({ categories, facets, query, priceCeiling }: CatalogFilterFormProps) {
  const ceiling = Math.max(5_000_000, priceCeiling);
  const sliderPivot = 700;
  const pivotPrice = 500_000;
  const sliderMax = 1_000;
  const priceToPosition = (price: number) => Math.round(price <= pivotPrice
    ? price / pivotPrice * sliderPivot
    : sliderPivot + (price - pivotPrice) / (ceiling - pivotPrice) * (sliderMax - sliderPivot));
  const positionToPrice = (position: number) => position <= sliderPivot
    ? Math.round(position / sliderPivot * pivotPrice / 1_000) * 1_000
    : Math.round((pivotPrice + (position - sliderPivot) / (sliderMax - sliderPivot) * (ceiling - pivotPrice)) / 10_000) * 10_000;
  const [minPrice, setMinPrice] = useState(Math.min(query.minPriceVnd ?? 0, ceiling));
  const [maxPrice, setMaxPrice] = useState(Math.max(minPrice, Math.min(query.maxPriceVnd ?? ceiling, ceiling)));
  const formRef = useRef<HTMLFormElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const priceReadyRef = useRef(false);
  const draggingPriceRef = useRef(false);

  function scheduleSubmit(delay: number) {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => formRef.current?.requestSubmit(), delay);
  }

  useEffect(() => {
    if (!priceReadyRef.current) {
      priceReadyRef.current = true;
      return;
    }
    if (!draggingPriceRef.current) scheduleSubmit(350);
  }, [minPrice, maxPrice]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const startPercent = priceToPosition(minPrice) / sliderMax * 100;
  const endPercent = priceToPosition(maxPrice) / sliderMax * 100;

  return (
    <form ref={formRef} className="filter-panel" action="/products" method="get" aria-label="Bộ lọc sản phẩm">
      <div className="field">
        <label htmlFor="catalog-search">Tìm kiếm</label>
        <input id="catalog-search" name="search" type="search" defaultValue={query.search ?? ''}
          onInput={() => scheduleSubmit(450)} />
      </div>
      <div className="field">
        <label htmlFor="catalog-category">Danh mục</label>
        <select id="catalog-category" name="category" defaultValue={query.category ?? ''}
          onChange={() => scheduleSubmit(0)}>
          <option value="">Tất cả sản phẩm</option>
          {categories.map((category) => (
            <option key={category.id} value={category.slug}>
              {[...(category.ancestors ?? []).map((ancestor) => ancestor.name), category.name].join(' / ')}
            </option>
          ))}
        </select>
      </div>
      <div className="field catalog-price-field">
        <span className="catalog-price-title">Khoảng giá</span>
        <div className="catalog-price-values">
          <label htmlFor="catalog-min-price">Từ <strong>{formatVnd(minPrice)}</strong></label>
          <label htmlFor="catalog-max-price">Đến <strong>{formatVnd(maxPrice)}</strong></label>
        </div>
        <div className="catalog-price-slider">
          <div className="catalog-price-track" style={{ background: `linear-gradient(to right, #e3d5ca ${startPercent}%, var(--coral) ${startPercent}%, var(--coral) ${endPercent}%, #e3d5ca ${endPercent}%)` }} />
          <input id="catalog-min-price" aria-label="Giá từ" aria-valuetext={formatVnd(minPrice)} type="range"
            min="0" max={sliderMax} step="1" value={priceToPosition(minPrice)}
            onChange={(event) => setMinPrice(Math.min(positionToPrice(Number(event.target.value)), maxPrice))}
            onPointerDown={() => { draggingPriceRef.current = true; }}
            onPointerUp={() => { draggingPriceRef.current = false; scheduleSubmit(0); }}
            onPointerCancel={() => { draggingPriceRef.current = false; scheduleSubmit(0); }} />
          <input id="catalog-max-price" aria-label="Giá đến" aria-valuetext={formatVnd(maxPrice)} type="range"
            min="0" max={sliderMax} step="1" value={priceToPosition(maxPrice)}
            onChange={(event) => setMaxPrice(Math.max(positionToPrice(Number(event.target.value)), minPrice))}
            onPointerDown={() => { draggingPriceRef.current = true; }}
            onPointerUp={() => { draggingPriceRef.current = false; scheduleSubmit(0); }}
            onPointerCancel={() => { draggingPriceRef.current = false; scheduleSubmit(0); }} />
        </div>
        <input type="hidden" name="minPriceVnd" value={minPrice} disabled={minPrice === 0} />
        <input type="hidden" name="maxPriceVnd" value={maxPrice} disabled={maxPrice === ceiling} />
      </div>
      {facets.map(({ key, label, options }) => {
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
            <select id={`facet-${key}`} name={isDyeLot ? 'dyeLot' : 'attribute'}
              defaultValue={selected ? optionValue(selected) : ''} onChange={() => scheduleSubmit(0)}>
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
        <select id="catalog-sort" name="sort" defaultValue={query.sort} onChange={() => scheduleSubmit(0)}>
          <option value="popular">Nổi bật nhất</option>
          <option value="price-asc">Giá thấp đến cao</option>
          <option value="price-desc">Giá cao đến thấp</option>
          <option value="newest">Mới nhất</option>
        </select>
      </div>
      <button className="btn btn-outline catalog-clear-filters" type="button"
        onClick={() => window.location.assign('/products')}>Xóa bộ lọc</button>
    </form>
  );
}
