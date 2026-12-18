'use client';

import React, { useMemo, useState } from 'react';
import { formatVnd, type ProductSummary } from '@handmade/shared-types';
import { resolveAdminImageUrl, useAdminWebUrl } from '../admin-web-url';

function ProductThumbnail({ imageUrl, webUrl }: { imageUrl?: string; webUrl: string }) {
  const [failed, setFailed] = useState(false);
  const src = imageUrl ? resolveAdminImageUrl(imageUrl, webUrl) : undefined;
  return <span className="table-thumb" aria-hidden="true">{src && !failed ?
    <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} /> :
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="12" r="8"/><path d="M6 9c4 1 7.5 3 10.5 7M9 5c2 4 2 8 1 14"/></svg>}</span>;
}

export interface AdminProductsTableProps {
  products: ProductSummary[];
  onEdit: (product: ProductSummary) => void;
  onDelete: (product: ProductSummary) => void;
  readOnly?: boolean;
  pageSize?: number;
}

export function AdminProductsTable({
  products,
  onEdit,
  onDelete,
  readOnly = false,
  pageSize = 8,
}: AdminProductsTableProps) {
  const webUrl = useAdminWebUrl();
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [page, setPage] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      if (categoryFilter && product.categorySlug !== categoryFilter) {
        return false;
      }
      if (stockFilter === 'low' && !(product.stock > 0 && product.stock <= (product.lowStockThreshold ?? 5))) return false;
      if (stockFilter === 'out' && product.stock !== 0) return false;
      if (searchTerm.trim()) {
        const needle = searchTerm.trim().toLowerCase();
        const inName = product.name.toLowerCase().includes(needle);
        const inCode = product.code.toLowerCase().includes(needle);
        if (!inName && !inCode) return false;
      }
      return true;
    });
  }, [products, searchTerm, categoryFilter, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = filteredProducts.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div>
      <div className="admin-toolbar">
        <input
          className="admin-search"
          type="search"
          placeholder="Tìm theo tên hoặc mã sản phẩm"
          aria-label="Tìm sản phẩm"
          value={searchTerm}
          onChange={(event) => {
            setSearchTerm(event.target.value);
            setPage(1);
          }}
        />
        <select
          className="admin-search"
          aria-label="Lọc danh mục"
          value={categoryFilter}
          onChange={(event) => {
            setCategoryFilter(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả danh mục</option>
          <option value="len-soi">Len sợi</option>
          <option value="bo-kit-diy">Bộ kit DIY</option>
          <option value="handmade">Handmade</option>
          <option value="dung-cu">Dụng cụ</option>
        </select>
        <select className="admin-search" aria-label="Lọc tồn kho" value={stockFilter}
          onChange={(event) => { setStockFilter(event.target.value); setPage(1); }}>
          <option value="">Tất cả tồn kho</option><option value="low">Sắp hết hàng</option><option value="out">Hết hàng</option>
        </select>
      </div>

      {filteredProducts.length === 0 ? (
        <div
          className="admin-card"
          role="status"
          aria-label="Chưa có sản phẩm nào"
          style={{ textAlign: 'center', padding: '42px 24px' }}
        >
          <h3>Chưa có sản phẩm nào</h3>
          <p className="muted">
            Hãy thêm sản phẩm mới hoặc điều chỉnh bộ lọc tìm kiếm của bạn.
          </p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Mã</th>
                  <th>Danh mục</th>
                  <th>Giá</th>
                  <th>Tồn kho</th>
                  <th>Trạng thái</th>
                  {!readOnly && <th>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {pagedProducts.map((product) => {
                  const isLowStock = product.stock <= (product.lowStockThreshold ?? 5);
                  const isConfirming = confirmDeleteId === product.id;

                  return (
                    <tr key={product.id}>
                      <td>
                        <div className="table-product">
                          <ProductThumbnail key={`${product.id}:${product.imageUrl ?? ''}`} imageUrl={product.imageUrl} webUrl={webUrl} />
                          <strong>{product.name}</strong>
                        </div>
                      </td>
                      <td>{product.code}</td>
                      <td>{product.categoryName}</td>
                      <td className="money">{formatVnd(product.priceVnd)}</td>
                      <td>{product.stock}</td>
                      <td>
                        <span className={`status ${isLowStock ? 'pending' : 'done'}`}>
                          {product.status !== 'active' ? product.status : product.stock === 0 ? 'Hết hàng' : isLowStock ? 'Sắp hết' : 'Đang bán'}
                        </span>
                      </td>
                      {!readOnly && <td>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() => onEdit(product)}
                          >
                            Sửa
                          </button>
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                className="mini-btn"
                                style={{
                                  borderColor: 'var(--danger)',
                                  color: 'var(--danger)',
                                  fontWeight: 700,
                                }}
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  onDelete(product);
                                }}
                              >
                                Xác nhận lưu trữ
                              </button>
                              <button
                                type="button"
                                className="mini-btn"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Hủy
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() => setConfirmDeleteId(product.id)}
                            >
                              Lưu trữ
                            </button>
                          )}
                        </div>
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            {Array.from({ length: totalPages }, (_, index) => index + 1).map((pageNumber) => (
              <button
                key={pageNumber}
                type="button"
                className={pageNumber === safePage ? 'active' : ''}
                onClick={() => setPage(pageNumber)}
              >
                {pageNumber}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
