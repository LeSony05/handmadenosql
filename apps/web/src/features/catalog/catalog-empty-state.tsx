import React from 'react';

export interface CatalogEmptyStateProps {
  title?: string;
  description?: string;
  onReset?: () => void;
}

export function CatalogEmptyState({
  title = 'Không tìm thấy sản phẩm phù hợp',
  description = 'Thử đổi từ khóa hoặc chọn danh mục khác để khám phá thêm những món đồ thủ công từ Mây & Len.',
  onReset,
}: CatalogEmptyStateProps) {
  return (
    <div
      className="empty-state surface"
      role="status"
      aria-label={title}
      style={{
        padding: '48px 28px',
        textAlign: 'center',
        borderRadius: 'var(--radius)',
      }}
    >
      <span className="eyebrow">Góc nguyên liệu</span>
      <h3 style={{ fontSize: '1.45rem', marginBottom: '10px' }}>{title}</h3>
      <p className="muted" style={{ maxWidth: '460px', marginInline: 'auto', marginBottom: '22px' }}>
        {description}
      </p>
      {onReset ? (
        <button type="button" className="btn btn-outline" onClick={onReset}>
          Xóa bộ lọc
        </button>
      ) : null}
    </div>
  );
}
