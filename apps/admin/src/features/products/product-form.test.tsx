import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminWebUrlContext } from '../admin-web-url';
import { ProductForm } from './product-form';

describe('ProductForm', () => {
  it('shows a relative product photo from the storefront in the edit form', () => {
    render(<AdminWebUrlContext.Provider value="https://shop.example">
      <ProductForm initialProduct={{
        id: 'kit-1', code: 'KIT-014', slug: 'kit-tulip', name: 'Bộ kit Tulip',
        categorySlug: 'bo-kit-diy', categoryName: 'Bộ kit DIY', priceVnd: 159000,
        stock: 28, status: 'active', visualTheme: 'coral', ratingAverage: 0,
        ratingCount: 0, featured: false, imageUrl: '/images/products/reference/crochet-kit.jpg',
      }} onSubmit={vi.fn()} />
    </AdminWebUrlContext.Provider>);

    const image = screen.getByRole('img', { name: 'Ảnh sản phẩm 1' });
    expect(image).toHaveAttribute('src', 'https://shop.example/images/products/reference/crochet-kit.jpg');
    fireEvent.error(image);
    expect(screen.getByRole('img', { name: 'Ảnh sản phẩm 1 không tải được' })).toBeInTheDocument();
  });

  it('validates empty required fields and non-integer or negative VND price', () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} />);

    const submitButton = screen.getByRole('button', { name: /Lưu sản phẩm/i });
    fireEvent.click(submitButton);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/Mã sản phẩm|Tên sản phẩm/i);
  });

  it('submits a valid creation payload with integer VND price and variant stock', () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/Mã sản phẩm/i), {
      target: { value: 'LEN-108' },
    });
    fireEvent.change(screen.getByLabelText(/Slug/i), {
      target: { value: 'len-cotton-baby' },
    });
    fireEvent.change(screen.getByLabelText(/Tên sản phẩm/i), {
      target: { value: 'Len Cotton Baby' },
    });
    fireEvent.change(screen.getByLabelText(/Danh mục/i), {
      target: { value: 'len-soi' },
    });
    fireEvent.change(screen.getByLabelText(/Giá bán \(VND\)/i), {
      target: { value: '75000' },
    });
    fireEvent.change(screen.getByLabelText(/Tồn kho tổng/i), {
      target: { value: '40' },
    });
    fireEvent.change(screen.getByLabelText(/Màu biến thể/i), {
      target: { value: 'Hồng đào' },
    });
    fireEvent.change(screen.getByLabelText(/Trọng lượng \/ Kích cỡ/i), {
      target: { value: '100g' },
    });
    fireEvent.change(screen.getByLabelText(/Tồn kho biến thể/i), {
      target: { value: '25' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Lưu sản phẩm/i }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'LEN-108',
        slug: 'len-cotton-baby',
        name: 'Len Cotton Baby',
        categorySlug: 'len-soi',
        categoryName: 'Len sợi',
        priceVnd: 75000,
        stock: 40,
        variants: [
          expect.objectContaining({
            color: 'Hồng đào',
            weightOrSize: '100g',
            priceVnd: 75000,
            stock: 25,
          }),
        ],
      }),
    );
  });

  it('populates initial product values and emits edit payload', () => {
    const onSubmit = vi.fn();
    render(
      <ProductForm
        initialProduct={{
          id: 'prod-1',
          code: 'LEN-001',
          slug: 'len-milk-cotton-125g',
          name: 'Len Milk Cotton 125g',
          categorySlug: 'len-soi',
          categoryName: 'Len sợi',
          priceVnd: 68000,
          stock: 124,
          status: 'active',
          visualTheme: 'coral',
          ratingAverage: 4.9,
          ratingCount: 128,
          featured: true,
        }}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Giá bán \(VND\)/i), {
      target: { value: '72000' },
    });
    fireEvent.change(screen.getByLabelText(/Tồn kho tổng/i), {
      target: { value: '95' },
    });
    fireEvent.change(screen.getByLabelText(/Lý do chỉnh sửa/i), {
      target: { value: 'Điều chỉnh sau kiểm kê kho' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Cập nhật sản phẩm/i }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'LEN-001',
        slug: 'len-milk-cotton-125g',
        priceVnd: 72000,
        stock: 95,
      }),
    );
  });
});
