import { fireEvent, render, screen } from '@testing-library/react';
import type { ProductDetail as ProductDetailDto } from '@handmade/shared-types';
import { describe, expect, it } from 'vitest';
import { ProductDetail } from './product-detail';

const sampleProduct: ProductDetailDto = {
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
  shortDescription: 'Sợi len mềm, nhẹ, ít xù và lên màu chuẩn.',
  descriptionTitle: 'Mềm, bền và dễ làm quen.',
  descriptionParagraphs: [
    'Milk Cotton là dòng len pha cotton có độ mềm vừa phải, bề mặt mịn và ít tách sợi.',
  ],
  recommendedUses: ['Đồ trang trí nhà', 'Thú bông amigurumi'],
  careInstructions: [
    {
      step: '01',
      title: 'Giặt nhẹ bằng tay',
      detail: 'Ưu tiên nước mát dưới 30°C và xà phòng dịu nhẹ.',
    },
  ],
  benefits: ['Thành phần: 60% cotton, 40% acrylic cao cấp'],
  specifications: [
    { label: 'Mã sản phẩm', value: 'LEN-MC-125-CORAL' },
    { label: 'Xuất xứ', value: 'Việt Nam' },
  ],
  variants: [
    {
      sku: 'LEN-001-CORAL-125',
      color: 'Cam san hô',
      colorHex: '#ec6847',
      material: '60% Cotton, 40% Acrylic',
      weightOrSize: '125g',
      priceVnd: 68000,
      stock: 24,
    },
    {
      sku: 'LEN-001-MINT-250',
      color: 'Xanh mint',
      colorHex: '#bde3d1',
      material: '60% Cotton, 40% Acrylic',
      weightOrSize: '250g',
      priceVnd: 128000,
      stock: 65,
    },
  ],
  relatedProducts: [
    {
      id: 'rel-1',
      code: 'LEN-003',
      slug: 'len-milk-cotton-mint',
      name: 'Len Milk Cotton Mint',
      categorySlug: 'len-soi',
      categoryName: 'Len sợi',
      priceVnd: 68000,
      stock: 64,
      status: 'active',
      tag: 'Phối màu đẹp',
      visualTheme: 'mint',
      ratingAverage: 4.9,
      ratingCount: 94,
      featured: false,
    },
    {
      id: 'rel-2',
      code: 'LEN-004',
      slug: 'len-cotton-lavender',
      name: 'Len Cotton Lavender',
      categorySlug: 'len-soi',
      categoryName: 'Len sợi',
      priceVnd: 72000,
      stock: 52,
      status: 'active',
      tag: 'Mới về',
      visualTheme: 'purple',
      ratingAverage: 4.8,
      ratingCount: 67,
      featured: false,
    },
    {
      id: 'rel-3',
      code: 'KIT-015',
      slug: 'combo-len-pastel-5-mau',
      name: 'Combo len Pastel 5 màu',
      categorySlug: 'bo-kit-diy',
      categoryName: 'Bộ kit DIY',
      priceVnd: 299000,
      compareAtPriceVnd: 340000,
      stock: 36,
      status: 'active',
      tag: 'Bộ tiết kiệm',
      visualTheme: 'yellow',
      ratingAverage: 5.0,
      ratingCount: 52,
      featured: false,
    },
    {
      id: 'rel-4',
      code: 'DC-009',
      slug: 'bo-kim-moc-co-ban',
      name: 'Bộ kim móc cơ bản',
      categorySlug: 'dung-cu',
      categoryName: 'Dụng cụ',
      priceVnd: 129000,
      stock: 70,
      status: 'active',
      tag: 'Cần cho dự án',
      visualTheme: 'cream',
      ratingAverage: 4.7,
      ratingCount: 81,
      featured: false,
    },
  ],
};

describe('ProductDetail', () => {
  it('switches detail tabs, updates variant price/stock, and renders four related product cards', () => {
    render(<ProductDetail product={sampleProduct} />);

    expect(screen.getByRole('heading', { name: 'Len Milk Cotton 125g' })).toBeInTheDocument();
    expect(screen.getByText('Mềm, bền và dễ làm quen.')).toBeInTheDocument();

    const specTab = screen.getByRole('tab', { name: /Thông số kỹ thuật/i });
    fireEvent.click(specTab);
    expect(screen.getByText('LEN-MC-125-CORAL')).toBeInTheDocument();

    const reviewsTab = screen.getByRole('tab', { name: /Đánh giá/i });
    fireEvent.click(reviewsTab);
    expect(screen.getByText(/Khách hàng nói gì\?/i)).toBeInTheDocument();

    const mintVariantBtn = screen.getByRole('button', { name: /Xanh mint • 250g/i });
    fireEvent.click(mintVariantBtn);
    expect(screen.getByText('Còn 65 sản phẩm')).toBeInTheDocument();
    expect(screen.getByText(/Thêm vào giỏ • 128\.000đ/i)).toBeInTheDocument();

    expect(screen.getByText('Len Milk Cotton Mint')).toBeInTheDocument();
    expect(screen.getByText('Len Cotton Lavender')).toBeInTheDocument();
    expect(screen.getByText('Combo len Pastel 5 màu')).toBeInTheDocument();
    expect(screen.getByText('Bộ kim móc cơ bản')).toBeInTheDocument();
  });

  it('renders a clear not-found screen when product is null', () => {
    render(<ProductDetail product={null} missingSlug="len-khong-co" />);

    expect(screen.getByRole('heading', { name: /Không tìm thấy sản phẩm/i })).toBeInTheDocument();
    expect(screen.getByText(/len-khong-co/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Quay lại danh sách sản phẩm/i })).toBeInTheDocument();
  });
});
