'use client';

import React, { useEffect, useState } from 'react';
import type { CategorySummary } from '@handmade/shared-types';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadCategories() {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/categories`, { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as { items?: CategorySummary[] };
        setCategories(json.items ?? []);
      }
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCategories();
  }, []);

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">MongoDB Collection: danh_muc</span>
          <h1>Quản lý danh mục sản phẩm</h1>
          <p>Theo dõi cấu trúc phân cấp danh mục và khuôn mẫu thuộc tính đa hình (Attribute Template).</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={loadCategories} disabled={loading}>
          {loading ? 'Đang tải...' : 'Làm mới danh mục'}
        </button>
      </div>

      {feedback ? (
        <div className="admin-card" role="status">{feedback}</div>
      ) : null}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Tên danh mục</th>
              <th>Slug</th>
              <th>Mô tả</th>
              <th>Số sản phẩm</th>
              <th>Thuộc tính đa hình</th>
            </tr>
          </thead>
          <tbody>
            {categories.map((cat) => (
              <tr key={cat.id}>
                <td><strong>{cat.name}</strong></td>
                <td><code>{cat.slug}</code></td>
                <td className="muted">{cat.description}</td>
                <td><span className="status done">{cat.productCount} sản phẩm</span></td>
                <td>
                  {cat.attributeTemplate && cat.attributeTemplate.length > 0
                    ? cat.attributeTemplate.map((a) => a.label).join(', ')
                    : 'Chuẩn cơ bản'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
