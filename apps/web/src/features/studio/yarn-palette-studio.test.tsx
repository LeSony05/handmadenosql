import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProductSummary, StudioProject } from '@handmade/shared-types';
import { afterEach, expect, it, vi } from 'vitest';
import { YarnPaletteStudio } from './yarn-palette-studio';

const memberFetch = vi.fn();
const getMemberSession = vi.fn();
vi.mock('../commerce/storefront-session', () => ({
  getMemberSession: () => getMemberSession(),
  memberFetch: (...args: unknown[]) => memberFetch(...args),
}));

const yarn: ProductSummary = {
  id: 'p1', code: 'LEN-1', slug: 'len-cotton', name: 'Len Cotton', productType: 'yarn',
  categorySlug: 'len-soi', categoryName: 'Len sợi', priceVnd: 68000, stock: 10,
  status: 'active', visualTheme: 'coral', ratingAverage: 4.9, ratingCount: 8, featured: false,
  variantOptions: [
    { sku: 'CORAL-125', color: 'Cam', colorHex: '#ec6847', weightOrSize: '125g',
      priceVnd: 68000, stock: 5, dyeLot: 'DL-A' },
    { sku: 'MINT-125', color: 'Mint', colorHex: '#bde3d1', weightOrSize: '125g',
      priceVnd: 72000, stock: 5, dyeLot: 'DL-B' },
  ],
};
const project: StudioProject = {
  id: 'scarf', name: 'Khăn choàng', tagline: 'Mẫu thử', baseSkeins: { S: 3, M: 4, L: 6 },
  yarnWeightGrams: 125, maxColors: 4, recommendedHookMm: 'Kim móc 4.0mm',
  estimatedHours: { S: '4 giờ', M: '6 giờ', L: '8 giờ' }, active: true, sortOrder: 0,
};

afterEach(() => { vi.unstubAllGlobals(); memberFetch.mockReset(); getMemberSession.mockReset(); });

it('keeps selected yarn colors as separate real SKUs in a customer cart', async () => {
  getMemberSession.mockReturnValue({ user: { id: 'customer-1', role: 'customer' }, accessToken: 'token' });
  memberFetch.mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  render(<YarnPaletteStudio products={[yarn]} projects={[project]} />);

  fireEvent.click(screen.getByRole('button', { name: /Len Cotton · Cam · 125g/ }));
  fireEvent.click(screen.getByRole('button', { name: /Len Cotton · Mint · 125g/ }));
  fireEvent.click(screen.getByLabelText(/Kèm dụng cụ khuyên dùng/));
  fireEvent.click(screen.getByRole('button', { name: 'Thêm nguyên liệu đã chọn vào giỏ' }));

  await waitFor(() => expect(memberFetch).toHaveBeenCalledTimes(2));
  expect(memberFetch.mock.calls.map((call) => JSON.parse(call[1].body).variantSku)).toEqual(['CORAL-125', 'MINT-125']);
  expect(memberFetch.mock.calls.every((call) => call[1].headers.Authorization === 'Bearer token')).toBe(true);
  expect(await screen.findByRole('link', { name: 'Mở giỏ hàng →' })).toHaveAttribute('href', '/cart');
});

it('asks a guest to log in before adding a yarn palette', () => {
  getMemberSession.mockReturnValue(null);
  render(<YarnPaletteStudio products={[yarn]} projects={[project]} />);
  fireEvent.click(screen.getByRole('button', { name: /Len Cotton · Cam · 125g/ }));
  fireEvent.click(screen.getByLabelText(/Kèm dụng cụ khuyên dùng/));
  fireEvent.click(screen.getByRole('button', { name: 'Thêm nguyên liệu đã chọn vào giỏ' }));
  expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login?next=%2Fstudio');
  expect(memberFetch).not.toHaveBeenCalled();
});
