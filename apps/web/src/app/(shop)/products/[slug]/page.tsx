import React from 'react';
import type { Metadata } from 'next';
import type { ProductDetail as ProductDetailDto } from '@handmade/shared-types';
import { fetchProductBySlug } from '@/features/catalog/catalog-api';
import { ProductDetail } from '@/features/catalog/product-detail';

export const dynamic = 'force-dynamic';

export interface ProductDetailPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ProductDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await fetchProductBySlug(slug).catch(() => null);
  if (!product) return { title: 'Không tìm thấy sản phẩm | Mây & Len', robots: { index: false } };
  const description = product.shortDescription || `${product.name} tại Mây & Len. Xem giá, tồn kho và thông tin sản phẩm.`;
  return { title: `${product.name} | Mây & Len`, description,
    openGraph: { title: product.name, description, images: product.imageUrl ? [{ url: product.imageUrl }] : [] } };
}

export default async function ProductDetailPage({ params }: ProductDetailPageProps) {
  const { slug } = await params;
  let product: ProductDetailDto | null = null;

  try {
    product = await fetchProductBySlug(slug);
  } catch {
    product = null;
  }

  return <ProductDetail product={product} missingSlug={slug} />;
}
