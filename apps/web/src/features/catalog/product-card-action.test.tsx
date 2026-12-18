import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProductSummary } from '@handmade/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductCardAction } from './product-card-action';

const memberFetch = vi.fn();
const getMemberSession = vi.fn();
vi.mock('../commerce/storefront-session', () => ({
  getMemberSession: () => getMemberSession(),
  memberFetch: (...args: unknown[]) => memberFetch(...args),
}));

const product: ProductSummary = {
  id: 'p1', code: 'LEN-1', slug: 'len-cotton', name: 'Len Cotton',
  categorySlug: 'len-soi', categoryName: 'Len sợi', priceVnd: 68000,
  stock: 5, status: 'active', visualTheme: 'coral', ratingAverage: 4.9,
  ratingCount: 8, featured: false,
};

const variant = (sku: string, color: string) => ({ sku, color, colorHex: '#ffffff',
  material: 'Cotton', weightOrSize: '125g', priceVnd: 68000, stock: 3 });

afterEach(() => { vi.unstubAllGlobals(); memberFetch.mockReset(); getMemberSession.mockReset(); });

describe('ProductCardAction', () => {
  it('adds a product with one available variant and shows the cart link', async () => {
    getMemberSession.mockReturnValue({ user: { id: 'customer-1', role: 'customer' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true,
      json: async () => ({ ...product, variants: [variant('SKU-1', 'Cam')] }) }));
    memberFetch.mockResolvedValue({ ok: true });
    render(<ProductCardAction product={product} />);

    fireEvent.click(screen.getByRole('button', { name: 'Thêm Len Cotton vào giỏ hàng' }));

    await waitFor(() => expect(memberFetch).toHaveBeenCalledOnce());
    expect(memberFetch.mock.calls[0]![0]).toContain('/carts/user/customer-1/items');
    expect(JSON.parse(memberFetch.mock.calls[0]![1].body)).toEqual({
      productSlug: 'len-cotton', variantSku: 'SKU-1', quantity: 1,
    });
    expect(await screen.findByRole('link', { name: 'Xem giỏ hàng' })).toHaveAttribute('href', '/cart');
  });

  it('preselects the first available variant and adds it on the first click', async () => {
    getMemberSession.mockReturnValue({ user: { id: 'customer-1', role: 'customer' } });
    memberFetch.mockResolvedValue({ ok: true });
    render(<ProductCardAction product={{ ...product, variantOptions: [variant('SKU-1', 'Cam'), variant('SKU-2', 'Mint')] }} />);

    const select = screen.getByRole('combobox', { name: 'Màu / kích cỡ' });
    expect(select).toHaveValue('SKU-1');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm Len Cotton vào giỏ hàng' }));
    await waitFor(() => expect(memberFetch).toHaveBeenCalledOnce());
    expect(JSON.parse(memberFetch.mock.calls[0]![1].body).variantSku).toBe('SKU-1');
  });

  it('uses the customer-selected variant', async () => {
    getMemberSession.mockReturnValue({ user: { id: 'customer-1', role: 'customer' } });
    memberFetch.mockResolvedValue({ ok: true });
    render(<ProductCardAction product={{ ...product, variantOptions: [variant('SKU-1', 'Cam'), variant('SKU-2', 'Mint')] }} />);
    const select = screen.getByRole('combobox', { name: 'Màu / kích cỡ' });
    fireEvent.change(select, { target: { value: 'SKU-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm Len Cotton vào giỏ hàng' }));

    await waitFor(() => expect(memberFetch).toHaveBeenCalledOnce());
    expect(JSON.parse(memberFetch.mock.calls[0]![1].body).variantSku).toBe('SKU-2');
  });

  it('asks a guest to log in before adding a product', async () => {
    getMemberSession.mockReturnValue(null);
    render(<ProductCardAction product={product} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm Len Cotton vào giỏ hàng' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Bạn cần đăng nhập để thêm sản phẩm vào giỏ hàng.');
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login?next=%2Fproducts%2Flen-cotton');
    expect(memberFetch).not.toHaveBeenCalled();
  });

  it('disables ordering when the product is sold out', () => {
    render(<ProductCardAction product={{ ...product, stock: 0 }} />);
    expect(screen.getByRole('button', { name: 'Thêm Len Cotton vào giỏ hàng' })).toBeDisabled();
    expect(screen.getByText('Tạm hết hàng')).toBeInTheDocument();
  });
});
