import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProductListQuerySchema } from '@handmade/shared-types';
import { CatalogFilterForm } from './catalog-filter-form';

afterEach(() => vi.restoreAllMocks());

const query = ProductListQuerySchema.parse({ limit: 12 });

it('updates results when a filter changes without an apply button', async () => {
  const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(() => {});
  render(<CatalogFilterForm categories={[{ id: 'cat-1', slug: 'len-soi', name: 'Len sợi',
    description: 'Len', accentToken: 'rose', productCount: 1 }]} facets={[]} query={query} priceCeiling={100_000} />);

  fireEvent.change(screen.getByLabelText('Danh mục'), { target: { value: 'len-soi' } });

  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: 'Áp dụng bộ lọc' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Xóa bộ lọc' })).toBeInTheDocument();
});

it('sets a price range using two slider handles', async () => {
  const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(() => {});
  render(<CatalogFilterForm categories={[]} facets={[]} query={query} priceCeiling={5_000_000} />);
  const form = screen.getByRole('form', { name: 'Bộ lọc sản phẩm' }) as HTMLFormElement;

  expect(new FormData(form).get('minPriceVnd')).toBeNull();
  expect(new FormData(form).get('maxPriceVnd')).toBeNull();
  expect(screen.getByRole('slider', { name: 'Giá đến' })).toHaveAttribute('aria-valuetext', '5.000.000đ');
  fireEvent.change(screen.getByRole('slider', { name: 'Giá từ' }), { target: { value: '28' } });
  fireEvent.change(screen.getByRole('slider', { name: 'Giá đến' }), { target: { value: '800' } });

  expect(new FormData(form).get('minPriceVnd')).toBe('20000');
  expect(new FormData(form).get('maxPriceVnd')).toBe('2000000');
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
});
