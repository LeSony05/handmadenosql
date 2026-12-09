import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CatalogFilterShell } from './catalog-filter-shell';

describe('CatalogFilterShell', () => {
  it('shows active filter count and toggles the filter controls', () => {
    render(<CatalogFilterShell activeCount={2}><form aria-label="Bộ lọc sản phẩm" /></CatalogFilterShell>);
    const toggle = screen.getByRole('button', { name: 'Bộ lọc & sắp xếp (2)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('form', { name: 'Bộ lọc sản phẩm' })).toBeInTheDocument();
  });
});
