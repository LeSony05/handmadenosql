'use client';

import React, { useState, type ReactNode } from 'react';

export function CatalogFilterShell({ activeCount, children }: { activeCount: number; children: ReactNode }) {
  const [open, setOpen] = useState(activeCount > 0);

  return <div className="catalog-filter-shell">
    <button type="button" className="catalog-filter-toggle" aria-controls="catalog-filter-fields"
      aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      <span>Bộ lọc & sắp xếp{activeCount > 0 ? ` (${activeCount})` : ''}</span>
      <span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    <div id="catalog-filter-fields" className={`catalog-filter-fields${open ? ' is-open' : ''}`}>
      {children}
    </div>
  </div>;
}
