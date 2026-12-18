'use client';

import React, { useEffect, useRef, useState } from 'react';
import { formatVnd, type ProductSummary } from '@handmade/shared-types';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export function HeaderSearch() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `${API_BASE}/products?search=${encodeURIComponent(trimmed)}&limit=6`,
          { cache: 'no-store' },
        );
        if (res.ok) {
          const json = (await res.json()) as { items?: ProductSummary[] };
          setResults(json.items ?? []);
          setOpen(true);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <div ref={wrapRef} className="header-search">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) {
            window.location.href = `/products?search=${encodeURIComponent(query.trim())}`;
          }
        }}
        className="header-search-form"
      >
        <input
          className="header-search-input"
          type="search"
          aria-label="Tìm kiếm nhanh sản phẩm"
          placeholder="Tìm len, kit, thú bông..."
          value={query}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          onChange={(e) => setQuery(e.target.value)}
        />
        <svg
          className="header-search-icon"
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <button className="header-search-submit" type="submit">Tìm</button>
      </form>

      {open && (results.length > 0 || loading) ? (
        <div
          style={{
            position: 'absolute',
            top: '44px',
            left: 0,
            right: 0,
            background: '#fff',
            border: '1px solid var(--line)',
            borderRadius: '14px',
            boxShadow: 'var(--shadow-lg)',
            padding: '8px',
            zIndex: 200,
            display: 'grid',
            gap: '4px',
          }}
        >
          {loading ? (
            <div className="muted" style={{ padding: '10px', fontSize: '.84rem' }}>
              Đang tìm kiếm...
            </div>
          ) : (
            results.map((item) => (
              <a
                key={item.slug}
                href={`/products/${item.slug}`}
                onClick={() => setOpen(false)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px',
                  borderRadius: '10px',
                  transition: 'background .15s',
                }}
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.name}
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '8px',
                      objectFit: 'cover',
                      flexShrink: 0,
                    }}
                  />
                ) : null}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: '.84rem',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.name}
                  </div>
                  <div className="money" style={{ fontSize: '.78rem', color: 'var(--coral-dark)', fontWeight: 700 }}>
                    {formatVnd(item.priceVnd)}
                  </div>
                </div>
              </a>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
