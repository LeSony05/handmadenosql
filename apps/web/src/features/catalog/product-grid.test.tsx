import { fireEvent, render, screen } from '@testing-library/react';
import type { CategorySummary, ProductSummary } from '@handmade/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { ProductGrid } from './product-grid';

const categories: CategorySummary[] = [
  {
    id: 'cat-1',
    slug: 'len-soi',
    name: 'Len sợi',
    description: '40+ bảng màu',
    accentToken: 'rose',
    productCount: 4,
  },
  {
    id: 'cat-2',
    slug: 'bo-kit-diy',
    name: 'Bộ kit DIY',
    description: 'Đủ đồ, dễ bắt đầu',
    accentToken: 'butter',
    productCount: 3,
  },
];

const products: ProductSummary[] = [
  {
    id: 'prod-1',
    code: 'LEN-001',
    slug: 'len-milk-cotton-125g',
    name: 'Len Milk Cotton 125g',
    categorySlug: 'len-soi',
    categoryName: 'Len sợi',
    priceVnd: 68000,
    compareAtPriceVnd: 78000,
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
    code: 'KIT-014',
    slug: 'bo-kit-moc-tulip',
    name: 'Bộ kit móc Tulip',
    categorySlug: 'bo-kit-diy',
    categoryName: 'Bộ kit DIY',
    priceVnd: 159000,
    stock: 28,
    status: 'active',
    tag: 'Cho người mới',
    visualTheme: 'mint',
    ratingAverage: 4.8,
    ratingCount: 89,
    featured: true,
  },
];

describe('ProductGrid', () => {
  it('renders product names, category labels, and integer VND formatted prices', () => {
    render(<ProductGrid products={products} categories={categories} />);

    expect(screen.getByText('Len Milk Cotton 125g')).toBeInTheDocument();
    expect(screen.getByText('Bộ kit móc Tulip')).toBeInTheDocument();
    expect(screen.getByText('68.000đ')).toBeInTheDocument();
    expect(screen.getByText('78.000đ')).toBeInTheDocument();
    expect(screen.getByText('159.000đ')).toBeInTheDocument();
  });

  it('emits filter and sort queries and supports local filtering when used interactively', () => {
    const onQueryChange = vi.fn();
    render(
      <ProductGrid
        products={products}
        categories={categories}
        onQueryChange={onQueryChange}
      />,
    );

    const kitCheckbox = screen.getByRole('radio', { name: /Bộ kit DIY/i });
    fireEvent.click(kitCheckbox);

    expect(onQueryChange).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'bo-kit-diy',
      }),
    );

    const sortSelect = screen.getByLabelText('Sắp xếp sản phẩm');
    fireEvent.change(sortSelect, { target: { value: 'price-asc' } });

    expect(onQueryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        category: 'bo-kit-diy',
        sort: 'price-asc',
      }),
    );
  });

  it('renders an accessible empty state when no products match the filter', () => {
    render(<ProductGrid products={[]} categories={categories} />);

    expect(
      screen.getByRole('status', { name: /Không tìm thấy sản phẩm phù hợp/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Thử đổi từ khóa hoặc chọn danh mục khác/i)).toBeInTheDocument();
  });
});
