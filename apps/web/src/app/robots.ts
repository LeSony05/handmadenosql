import type { MetadataRoute } from 'next';
export default function robots(): MetadataRoute.Robots {
  const site = (process.env.WEB_PUBLIC_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return { rules: [{ userAgent: '*', allow: '/', disallow: ['/account', '/cart', '/orders'] }], sitemap: `${site}/sitemap.xml` };
}
