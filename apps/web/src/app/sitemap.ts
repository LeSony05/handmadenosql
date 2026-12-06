import type { MetadataRoute } from 'next';
import { fetchProducts } from '@/features/catalog/catalog-api';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = (process.env.WEB_PUBLIC_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const paths = ['', '/products', '/faq', '/contact', '/policies/shipping', '/policies/returns', '/policies/privacy'];
  const entries: MetadataRoute.Sitemap = paths.map((path) => ({ url: `${site}${path}`, changeFrequency: 'weekly' }));
  try {
    const first = await fetchProducts({ limit: 48, page: 1 });
    const pages = Math.min(first.totalPages, 100);
    const results = [first];
    for (let page = 2; page <= pages; page++) results.push(await fetchProducts({ limit: 48, page }));
    for (const result of results) for (const product of result.items) entries.push({ url: `${site}/products/${encodeURIComponent(product.slug)}`, changeFrequency: 'weekly' });
  } catch { /* Static pages remain discoverable when API is temporarily unavailable. */ }
  return entries;
}
