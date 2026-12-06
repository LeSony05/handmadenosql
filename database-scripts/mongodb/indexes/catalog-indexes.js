// MongoDB index definition script for Mây & Len Handmade NoSQL catalog
// Usage with mongosh:
// mongosh "mongodb://handmade_admin:handmade_dev_password@127.0.0.1:27018/handmade?authSource=admin" database-scripts/mongodb/indexes/catalog-indexes.js

const targetDb = db.getSiblingDB('handmade');

targetDb.danh_muc.createIndex({ slug: 1 }, { unique: true, name: 'idx_danh_muc_slug_unique' });
targetDb.danh_muc.createIndex({ name: 1 }, { name: 'idx_danh_muc_name' });
targetDb.danh_muc.createIndex({ parentId: 1 }, { name: 'idx_danh_muc_parent_id' });

targetDb.san_pham.createIndex({ slug: 1 }, { unique: true, name: 'idx_san_pham_slug_unique' });
targetDb.san_pham.createIndex({ code: 1 }, { unique: true, name: 'idx_san_pham_code_unique' });
targetDb.san_pham.createIndex(
  {
    name: 'text',
    tag: 'text',
    'attributes.fiber_composition': 'text',
    shortDescription: 'text',
    code: 'text',
  },
  {
    weights: {
      name: 10,
      tag: 5,
      'attributes.fiber_composition': 3,
      shortDescription: 1,
      code: 4,
    },
    name: 'idx_products_text_search',
  },
);
targetDb.san_pham.createIndex(
  { categorySlug: 1, status: 1, priceVnd: 1, ratingAverage: -1 },
  { name: 'idx_products_category_status_price_rating' },
);
targetDb.san_pham.createIndex(
  { status: 1, createdAt: -1 },
  { name: 'idx_products_status_created_at' },
);
targetDb.san_pham.createIndex(
  { status: 1, ratingCount: -1 },
  { name: 'idx_products_status_popularity' },
);
targetDb.san_pham.createIndex(
  { 'variants.sku': 1 },
  { unique: true, sparse: true, name: 'idx_variants_sku_unique' },
);
targetDb.san_pham.createIndex(
  { 'variants.dyeLot': 1 },
  { sparse: true, name: 'idx_variants_dye_lot' },
);

targetDb.don_hang.createIndex(
  { userId: 1, createdAt: -1 },
  { name: 'idx_orders_customer_created' },
);
targetDb.don_hang.createIndex(
  { status: 1, createdAt: -1 },
  { name: 'idx_orders_status_created' },
);
targetDb.danh_gia.createIndex(
  { productSlug: 1, createdAt: -1 },
  { name: 'idx_reviews_product_created' },
);

print('Catalog indexes ensured on database: handmade');
