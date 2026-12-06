import React from 'react';
import type { ProductDetail as ProductDetailDto } from '@handmade/shared-types';
import { fetchProductBySlug } from '@/features/catalog/catalog-api';
import { ProductDetail } from '@/features/catalog/product-detail';

export const dynamic = 'force-dynamic';

export interface ProductDetailPageProps {
  params: Promise<{ slug: string }>;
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
