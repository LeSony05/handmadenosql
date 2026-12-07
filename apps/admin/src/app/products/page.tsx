'use client';

import React, { useEffect, useState } from 'react';
import {
  formatVnd,
  type CatalogStats,
  type AuthSession,
  type CategorySummary,
  type CreateProductInput,
  type ProductDetail,
  type ProductSummary,
} from '@handmade/shared-types';
import { AdminProductsTable } from '@/features/products/admin-products-table';
import { ProductForm } from '@/features/products/product-form';
import { StaffLogin } from '@/features/staff-login';
import { adminFetch } from '@/features/admin-session';
import { useStaffSession } from '@/features/use-staff-session';
import {
  createAdminProduct,
  deleteAdminProduct,
  listAdminProducts,
  updateAdminProduct,
} from '@/features/products/products-admin-api';

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface HealthReadySnapshot {
  status: string;
  databases: Record<'mongodb' | 'redis' | 'cassandra' | 'neo4j', string>;
}

export default function AdminProductsPage() {
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [health, setHealth] = useState<HealthReadySnapshot | null>(null);
  const [editingProduct, setEditingProduct] = useState<ProductDetail | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [session, setSession, sessionReady] = useStaffSession();

  async function refreshProducts() {
    try {
      const [response, statsRes, healthRes, categoriesRes] = await Promise.all([
        listAdminProducts(undefined, session?.accessToken),
        fetch(`${DEFAULT_API_BASE}/products/stats`, { cache: 'no-store' }).catch(() => null),
        fetch(`${DEFAULT_API_BASE}/health/ready`, { cache: 'no-store' }).catch(() => null),
        fetch(`${DEFAULT_API_BASE}/categories`, { cache: 'no-store' }).catch(() => null),
      ]);
      setProducts(response.items);
      if (categoriesRes?.ok) setCategories((await categoriesRes.json()).items);
      if (statsRes?.ok) {
        setStats((await statsRes.json()) as CatalogStats);
      }
      if (healthRes) {
        setHealth((await healthRes.json().catch(() => null)) as HealthReadySnapshot | null);
      }
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  useEffect(() => {
    if (session) void refreshProducts();
  }, [session]);

  async function handleFormSubmit(payload: CreateProductInput) {
    try {
      if (editingProduct) {
        await updateAdminProduct(editingProduct.id, {
          ...payload, expectedUpdatedAt: editingProduct.updatedAt,
        }, undefined, session?.accessToken);
        setFeedback(`Đã cập nhật sản phẩm "${payload.name}"`);
      } else {
        await createAdminProduct(payload, undefined, session?.accessToken);
        setFeedback(`Đã tạo sản phẩm "${payload.name}"`);
      }
      setEditingProduct(null);
      setShowForm(false);
      await refreshProducts();
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function handleDelete(product: ProductSummary) {
    try {
      await deleteAdminProduct(product.id, undefined, session?.accessToken);
      setFeedback(`Đã lưu trữ sản phẩm "${product.name}"`);
      await refreshProducts();
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function handleEdit(product: ProductSummary) {
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/products/${encodeURIComponent(product.slug)}`, {
        cache: 'no-store',
        headers: session ? { Authorization: `Bearer ${session.accessToken}` } : undefined,
      });
      if (!response.ok) throw new Error(`Không thể tải chi tiết sản phẩm (HTTP ${response.status})`);
      setEditingProduct(await response.json());
      setShowForm(true);
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  if (!sessionReady) return <div className="admin-card" role="status">Đang khôi phục phiên quản trị...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">Quản trị cửa hàng</span>
          <h1>Quản lý sản phẩm</h1>
          <p>Thêm, chỉnh sửa giá VND và theo dõi tồn kho của {products.length} sản phẩm.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditingProduct(null);
            setShowForm((prev) => !prev);
          }}
        >
          + Thêm sản phẩm
        </button>
      </div>

      {health ? (
        <section
          className="admin-card"
          aria-label="Trạng thái 4 cơ sở dữ liệu NoSQL"
          style={{ marginBottom: '18px' }}
        >
          <div className="admin-card-head">
            <h2>Trạng thái hệ thống dữ liệu</h2>
            <span className={`status ${health.status === 'ready' ? 'done' : 'pending'}`}>
              API: {health.status}
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
              padding: '0 20px 20px',
            }}
          >
            {(Object.entries(health.databases) as Array<[string, string]>).map(([db, st]) => (
              <div
                key={db}
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  border: '1px solid var(--line)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <strong style={{ textTransform: 'uppercase' }}>{db}</strong>
                <span className={`status ${st === 'up' ? 'done' : 'pending'}`}>{st}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {stats ? (
        <section
          className="admin-card"
          aria-label="Thống kê MongoDB Aggregation"
          style={{ marginBottom: '18px' }}
        >
          <div className="admin-card-head">
            <h2>Thống kê kho hàng (MongoDB Aggregation)</h2>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '12px',
              padding: '0 20px 20px',
            }}
          >
            <div style={{ padding: '12px', borderRadius: '12px', border: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: '.8rem' }}>Tổng sản phẩm hoạt động</div>
              <strong style={{ fontSize: '1.4rem' }}>{stats.totalProducts}</strong>
            </div>
            <div style={{ padding: '12px', borderRadius: '12px', border: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: '.8rem' }}>Tổng tồn kho</div>
              <strong style={{ fontSize: '1.4rem' }}>{stats.totalStock}</strong>
            </div>
            <div style={{ padding: '12px', borderRadius: '12px', border: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: '.8rem' }}>Giá trung bình</div>
              <strong className="money" style={{ fontSize: '1.4rem' }}>
                {formatVnd(stats.averagePriceVnd)}
              </strong>
            </div>
            <div style={{ padding: '12px', borderRadius: '12px', border: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: '.8rem' }}>Tổng giá trị tồn kho</div>
              <strong className="money" style={{ fontSize: '1.4rem' }}>
                {formatVnd(stats.totalInventoryValueVnd)}
              </strong>
            </div>
          </div>
        </section>
      ) : null}

      {feedback ? (
        <div
          role="status"
          style={{
            marginBottom: '18px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: '#d9f4e9',
            color: '#1e654f',
            fontWeight: 700,
          }}
        >
          {feedback}
        </div>
      ) : null}

      {showForm || editingProduct ? (
        <ProductForm
          initialProduct={editingProduct}
          categories={categories}
          onSubmit={handleFormSubmit}
          accessToken={session.accessToken}
          onCancel={() => {
            setEditingProduct(null);
            setShowForm(false);
          }}
        />
      ) : null}

      <AdminProductsTable
        products={products}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    </div>
  );
}
