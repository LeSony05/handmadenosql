import { fireEvent, render, screen } from '@testing-library/react';
import type { ProductSummary } from '@handmade/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { AdminWebUrlContext } from '../admin-web-url';
import { AdminProductsTable } from './admin-products-table';

const sampleProducts: ProductSummary[] = [
  {
    id: 'prod-1',
    code: 'LEN-001',
    slug: 'len-milk-cotton-125g',
    name: 'Len Milk Cotton 125g',
    categorySlug: 'len-soi',
    categoryName: 'Len sợi',
    priceVnd: 68000,
    stock: 124,
    status: 'active',
    tag: 'Bán chạy',
    visualTheme: 'coral',
    ratingAverage: 4.9,
    ratingCount: 128,
    featured: true,
  },
  {
    id: 'prod-2',
    code: 'HM-021',
    slug: 'tui-moc-daisy-mini',
    name: 'Túi móc Daisy mini',
    categorySlug: 'handmade',
    categoryName: 'Handmade',
    priceVnd: 289000,
    stock: 3,
    status: 'active',
    tag: 'Độc bản',
    visualTheme: 'yellow',
    ratingAverage: 5.0,
    ratingCount: 46,
    featured: true,
  },
];

describe('AdminProductsTable', () => {
  it('loads relative product images from the storefront and falls back when an image fails', () => {
    const { container } = render(<AdminWebUrlContext.Provider value="https://shop.example">
      <AdminProductsTable products={[{ ...sampleProducts[0]!, imageUrl: '/images/products/reference/coral-yarn.jpg' }]}
        onEdit={vi.fn()} onDelete={vi.fn()} />
    </AdminWebUrlContext.Provider>);
    const image = container.querySelector('.table-thumb img');
    expect(image).toHaveAttribute('src', 'https://shop.example/images/products/reference/coral-yarn.jpg');
    fireEvent.error(image!);
    expect(container.querySelector('.table-thumb img')).toBeNull();
    expect(container.querySelector('.table-thumb svg')).not.toBeNull();
  });

  it('renders formatted integer VND prices, stock status, and handles filtering', () => {
    render(
      <AdminProductsTable
        products={sampleProducts}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByText('Len Milk Cotton 125g')).toBeInTheDocument();
    expect(screen.getByText('LEN-001')).toBeInTheDocument();
    expect(screen.getByText('68.000đ')).toBeInTheDocument();
    expect(screen.getByText('289.000đ')).toBeInTheDocument();
    expect(screen.getByText('Sắp hết')).toBeInTheDocument();

    const searchInput = screen.getByLabelText('Tìm sản phẩm');
    fireEvent.change(searchInput, { target: { value: 'Daisy' } });

    expect(screen.queryByText('Len Milk Cotton 125g')).not.toBeInTheDocument();
    expect(screen.getByText('Túi móc Daisy mini')).toBeInTheDocument();
  });

  it('requires confirmation before calling onDelete', () => {
    const onDelete = vi.fn();
    render(
      <AdminProductsTable
        products={sampleProducts}
        onEdit={vi.fn()}
        onDelete={onDelete}
      />,
    );

    const deleteButtons = screen.getAllByRole('button', { name: /^Lưu trữ$/i });
    fireEvent.click(deleteButtons[0]!);

    expect(onDelete).not.toHaveBeenCalled();
    const confirmButton = screen.getByRole('button', { name: /Xác nhận lưu trữ/i });
    fireEvent.click(confirmButton);

    expect(onDelete).toHaveBeenCalledWith(sampleProducts[0]);
  });

  it('renders an intentional empty state when no products exist', () => {
    render(
      <AdminProductsTable
        products={[]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByRole('status', { name: /Chưa có sản phẩm nào/i })).toBeInTheDocument();
  });
});
