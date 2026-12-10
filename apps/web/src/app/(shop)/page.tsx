import React from 'react';
import type { CategorySummary, ProductSummary } from '@handmade/shared-types';
import { CatalogEmptyState } from '@/features/catalog/catalog-empty-state';
import { fetchCategories, fetchProducts } from '@/features/catalog/catalog-api';
import { ProductCard } from '@/features/catalog/product-card';
import { FlashSaleLeaderboard } from '@/features/studio/flash-sale-leaderboard';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let featuredProducts: ProductSummary[] = [];
  let categories: CategorySummary[] = [];
  let loadError: string | null = null;

  try {
    const [productsRes, catsRes] = await Promise.all([
      fetchProducts({ featured: true, limit: 4, sort: 'popular' }),
      fetchCategories(),
    ]);
    featuredProducts = productsRes.items;
    categories = catsRes;
  } catch (error) {
    loadError = (error as Error).message;
  }

  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">Mây &amp; Len · Đà Lạt</span>
            <h1>
              Một cuộn len, <span className="scribble">ngàn ý tưởng.</span>
            </h1>
            <p>
              Len sợi, bộ kit và món quà móc tay được chọn cho người thích tự làm.
              Chọn màu, tính số cuộn cần dùng rồi bắt đầu ngay tại tiệm.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href="/products">
                Khám phá bộ sưu tập
              </a>
              <a className="btn btn-outline" href="/studio">
                Mở Xưởng phối len
              </a>
            </div>
            <div className="hero-metrics">
              <span>Chọn theo lô nhuộm</span>
              <span>Tính số cuộn tự động</span>
              <span>Theo dõi đơn hàng</span>
            </div>
          </div>

          <div className="hero-mosaic">
            <div className="hero-photo hero-photo-main">
              <img
                src="/images/products/reference/merino-yarn.jpg"
                alt="Các cuộn len nhiều màu đặt trên bàn gỗ"
              />
              <span>Ảnh chụp tham khảo</span>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Editorial Categories */}
      <section className="section" id="categories">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Danh mục sản phẩm</span>
              <h2>Chọn nguyên liệu theo nhu cầu</h2>
            </div>
            <a className="btn btn-outline btn-sm" href="/products">
              Xem tất cả sản phẩm
            </a>
          </div>
          <div className="category-grid">
            {categories.map((category) => (
              <a
                key={category.slug}
                href={`/products?category=${category.slug}`}
                className="category-card"
              >
                <div>
                  <h3>{category.name}</h3>
                  <p>{category.description}</p>
                </div>
                <span className="category-pill">Khám phá →</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Featured Products */}
      <section className="section products-section" id="featured">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Được yêu thích nhất</span>
              <h2>Sản phẩm nổi bật tại tiệm</h2>
            </div>
            <a className="btn btn-outline btn-sm" href="/products">
              Xem toàn bộ 20 sản phẩm
            </a>
          </div>

          {loadError ? (
            <CatalogEmptyState
              title="Đang đánh thức máy chủ API..."
              description={`Hệ thống đang kết nối tới cụm dữ liệu (${loadError}). Vui lòng tải lại sau vài giây.`}
            />
          ) : (
            <div className="product-grid">
              {featuredProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
          {featuredProducts.some((product) => product.imageUrl?.startsWith('/images/products/')) &&
            <p className="catalog-image-note products-image-note">Ảnh sản phẩm mang tính minh họa</p>}
        </div>
      </section>

      {/* Clean Live Flash Sale & Top Hot Leaderboard (Redis) */}
      <FlashSaleLeaderboard />
    </>
  );
}
