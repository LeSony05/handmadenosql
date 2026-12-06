import { describe, expect, it } from 'vitest';
import { CategorySchema } from './modules/categories/category.schema.js';
import { ProductSchema } from './modules/products/product.schema.js';
import { UserSchema } from './modules/auth/user.schema.js';
import { OrderSchema } from './modules/orders/order.schema.js';
import { ReviewSchema } from './modules/reviews/review.schema.js';
import { CASSANDRA_ACTIVITY_TABLE } from './modules/activity-logs/activity-logs.service.js';

describe('Vietnamese database table names', () => {
  it('uses Vietnamese collection names in MongoDB without renaming code symbols', () => {
    expect(CategorySchema.get('collection')).toBe('danh_muc');
    expect(ProductSchema.get('collection')).toBe('san_pham');
    expect(UserSchema.get('collection')).toBe('nguoi_dung');
    expect(OrderSchema.get('collection')).toBe('don_hang');
    expect(ReviewSchema.get('collection')).toBe('danh_gia');
  });

  it('uses a Vietnamese table name in Cassandra', () => {
    expect(CASSANDRA_ACTIVITY_TABLE).toBe('hoat_dong_nguoi_dung_theo_ngay');
  });
});
