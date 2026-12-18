'use client';

import React, { useEffect, useState } from 'react';
import type { CategorySummary } from '@handmade/shared-types';
import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

function toSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export default function AdminCategoriesPage() {
  const [session, setSession, ready] = useStaffSession();
  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [accentToken, setAccentToken] = useState<'rose' | 'mint' | 'butter' | 'lavender'>('rose');
  const [parentId, setParentId] = useState('');
  const [editingSlug, setEditingSlug] = useState<string | null>(null);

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

  function resetForm() {
    setEditingSlug(null);
    setName('');
    setSlug('');
    setSlugEdited(false);
    setDescription('');
    setAccentToken('rose');
    setParentId('');
  }

  function startEdit(cat: CategorySummary) {
    setEditingSlug(cat.slug);
    setName(cat.name);
    setSlug(cat.slug);
    setSlugEdited(true);
    setDescription(cat.description);
    setAccentToken((cat.accentToken as typeof accentToken) || 'rose');
    setParentId(cat.parentId ?? '');
    setFeedback(null);
  }

  async function handleCreateCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const url = editingSlug
        ? `${API_BASE}/categories/${encodeURIComponent(editingSlug)}`
        : `${API_BASE}/categories`;
      const method = editingSlug ? 'PATCH' : 'POST';
      const payload = editingSlug
        ? {
            name: name.trim(),
            description: description.trim(),
            accentToken,
            parentId: parentId || null,
          }
        : {
            name: name.trim(),
            slug: slug.trim(),
            description: description.trim(),
            accentToken,
            parentId: parentId || null,
          };
      const res = await adminFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string | string[] };
      if (!res.ok) {
        const msg = Array.isArray(json.message) ? json.message.join(', ') : json.message;
        setFeedback(msg ?? (editingSlug ? 'Không thể cập nhật danh mục.' : 'Không thể tạo danh mục mới.'));
        return;
      }
      const wasEditing = Boolean(editingSlug);
      resetForm();
      setFeedback(wasEditing ? 'Đã cập nhật danh mục.' : 'Đã thêm danh mục mới.');
      await loadCategories();
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCategory(cat: CategorySummary) {
    if (!session || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminFetch(`${API_BASE}/categories/${encodeURIComponent(cat.slug)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setFeedback(json.message ?? 'Không thể xóa danh mục.');
        return;
      }
      setFeedback(`Đã xóa danh mục "${cat.name}".`);
      await loadCategories();
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">MongoDB Collection: danh_muc</span>
          <h1>Quản lý danh mục sản phẩm</h1>
          <p>Theo dõi cấu trúc phân cấp danh mục và khuôn mẫu thuộc tính đa hình (Attribute Template).</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => void loadCategories()} disabled={loading}>
          {loading ? 'Đang tải...' : 'Làm mới danh mục'}
        </button>
      </div>

      {feedback ? (
        <div className="admin-card" role="status">{feedback}</div>
      ) : null}

      <form className="admin-card" onSubmit={(event) => void handleCreateCategory(event)}>
        <h2>{editingSlug ? `Chỉnh sửa danh mục: ${editingSlug}` : 'Thêm danh mục mới'}</h2>
        <div className="form-grid">
          <label className="field">
            Tên danh mục
            <input
              required
              minLength={1}
              maxLength={120}
              placeholder="Ví dụ: Túi móc thủ công"
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!slugEdited && !editingSlug) setSlug(toSlug(next));
              }}
            />
          </label>
          <label className="field">
            Slug (URL)
            <input
              required
              maxLength={100}
              pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
              placeholder="tui-moc-thu-cong"
              disabled={Boolean(editingSlug)}
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
            />
          </label>
          <label className="field">
            Màu nhấn
            <select value={accentToken} onChange={(e) => setAccentToken(e.target.value as typeof accentToken)}>
              <option value="rose">Hồng (rose)</option>
              <option value="mint">Xanh bạc hà (mint)</option>
              <option value="butter">Vàng bơ (butter)</option>
              <option value="lavender">Tím oải hương (lavender)</option>
            </select>
          </label>
          <label className="field">
            Danh mục cha (tùy chọn)
            <select value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Không có (Danh mục gốc)</option>
              {categories.filter((c) => c.slug !== editingSlug).map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
          </label>
          <label className="field" style={{ gridColumn: 'span 2' }}>
            Mô tả danh mục
            <input
              required
              minLength={1}
              maxLength={500}
              placeholder="Mô tả ngắn hiển thị trên trang cửa hàng"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Đang lưu...' : editingSlug ? 'Lưu thay đổi' : 'Thêm danh mục'}
          </button>
          {editingSlug ? (
            <button type="button" className="btn btn-outline" onClick={resetForm} disabled={busy}>
              Hủy
            </button>
          ) : null}
        </div>
      </form>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Tên danh mục</th>
              <th>Slug</th>
              <th>Mô tả</th>
              <th>Số sản phẩm</th>
              <th>Thuộc tính đa hình</th>
              <th>Thao tác</th>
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
                <td>
                  <div className="table-actions">
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={busy}
                      onClick={() => startEdit(cat)}
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={busy || cat.productCount > 0}
                      title={cat.productCount > 0 ? 'Không thể xóa danh mục đang có sản phẩm' : 'Xóa danh mục'}
                      onClick={() => void handleDeleteCategory(cat)}
                    >
                      Xóa
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
