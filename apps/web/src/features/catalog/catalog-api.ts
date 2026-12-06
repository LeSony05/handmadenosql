import type {
  CategorySummary,
  PaginatedProducts,
  ProductDetail,
  ProductSort,
} from '@handmade/shared-types';

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export interface CatalogQueryInput {
  category?: string;
  search?: string;
  sort?: ProductSort;
  page?: number;
  limit?: number;
  featured?: boolean;
  dyeLot?: string;
  minPriceVnd?: number;
  maxPriceVnd?: number;
  attribute?: string[];
}

export async function fetchProducts(
  query: CatalogQueryInput = {},
  baseUrl: string = DEFAULT_API_BASE,
  faceted = false,
): Promise<PaginatedProducts> {
  const url = new URL(`${baseUrl.replace(/\/$/, '')}/products${faceted ? '/search' : ''}`);
  if (query.category) url.searchParams.set('category', query.category);
  if (query.search) url.searchParams.set('search', query.search);
  if (query.sort) url.searchParams.set('sort', query.sort);
  if (query.page) url.searchParams.set('page', String(query.page));
  if (query.limit) url.searchParams.set('limit', String(query.limit));
  if (query.featured !== undefined) url.searchParams.set('featured', String(query.featured));
  if (query.dyeLot) url.searchParams.set('dyeLot', query.dyeLot);
  if (query.minPriceVnd !== undefined) url.searchParams.set('minPriceVnd', String(query.minPriceVnd));
  if (query.maxPriceVnd !== undefined) url.searchParams.set('maxPriceVnd', String(query.maxPriceVnd));
  for (const attribute of query.attribute ?? []) url.searchParams.append('attribute', attribute);

  const response = await fetch(url.toString(), {
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`Không thể tải danh sách sản phẩm (HTTP ${response.status})`);
  }

  return (await response.json()) as PaginatedProducts;
}

export async function fetchCategories(
  baseUrl: string = DEFAULT_API_BASE,
): Promise<CategorySummary[]> {
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/categories`, {
    cache: 'no-store',
  });

  if (!response.ok) {
    return [];
  }

  const data = (await response.json()) as { items?: CategorySummary[] };
  return data.items ?? [];
}

export async function fetchProductBySlug(
  slug: string,
  baseUrl: string = DEFAULT_API_BASE,
): Promise<ProductDetail | null> {
  const response = await fetch(
    `${baseUrl.replace(/\/$/, '')}/products/${encodeURIComponent(slug)}`,
    {
      cache: 'no-store',
    },
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Không thể tải chi tiết sản phẩm (HTTP ${response.status})`);
  }

  return (await response.json()) as ProductDetail;
}
