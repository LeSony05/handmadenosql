import { adminFetch } from '@/features/admin-session';
import type {
  CreateProductInput,
  PaginatedProducts,
  ProductDetail,
  UpdateProductInput,
} from '@handmade/shared-types';

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export async function listAdminProducts(
  baseUrl: string = DEFAULT_API_BASE,
  token?: string,
): Promise<PaginatedProducts> {
  const response = await adminFetch(`${baseUrl.replace(/\/$/, '')}/products?limit=48`, {
    cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    throw new Error(`Không thể tải danh sách sản phẩm quản trị (HTTP ${response.status})`);
  }
  const first = (await response.json()) as PaginatedProducts;
  const items = [...first.items];
  for (let page = 2; page <= first.totalPages; page++) {
    const next = await adminFetch(`${baseUrl.replace(/\/$/, '')}/products?limit=48&page=${page}`, {
      cache: 'no-store', headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!next.ok) throw new Error(`Không thể tải trang sản phẩm ${page} (HTTP ${next.status})`);
    items.push(...((await next.json()) as PaginatedProducts).items);
  }
  return { ...first, items };
}

export async function createAdminProduct(
  input: CreateProductInput,
  baseUrl: string = DEFAULT_API_BASE,
  token?: string,
): Promise<ProductDetail> {
  const response = await adminFetch(`${baseUrl.replace(/\/$/, '')}/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? `Tạo sản phẩm thất bại (HTTP ${response.status})`);
  }
  return (await response.json()) as ProductDetail;
}

export async function updateAdminProduct(
  id: string,
  input: UpdateProductInput,
  baseUrl: string = DEFAULT_API_BASE,
  token?: string,
): Promise<ProductDetail> {
  const response = await adminFetch(
    `${baseUrl.replace(/\/$/, '')}/products/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? `Cập nhật sản phẩm thất bại (HTTP ${response.status})`);
  }
  return (await response.json()) as ProductDetail;
}

export async function deleteAdminProduct(
  id: string,
  baseUrl: string = DEFAULT_API_BASE,
  token?: string,
): Promise<{ deleted: true; id: string }> {
  const response = await adminFetch(
    `${baseUrl.replace(/\/$/, '')}/products/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
  if (!response.ok) {
    throw new Error(`Xóa sản phẩm thất bại (HTTP ${response.status})`);
  }
  return (await response.json()) as { deleted: true; id: string };
}
