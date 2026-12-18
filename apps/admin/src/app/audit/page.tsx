'use client';

import React, { useEffect, useState } from 'react';
import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
type AuditEntry = { _id: string; action: string; actorId: string; targetType: string;
  targetId: string; reason: string; at: string; before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null };

const ACTION_LABELS: Record<string, string> = {
  DEMO_STOCK_COUNT_APPROVED: 'Duyệt kiểm kê tồn kho (Mẫu)',
  STOCK_COUNT_APPROVED: 'Duyệt kiểm kê tồn kho',
  DEMO_PRODUCT_PRICE_UPDATED: 'Cập nhật giá sản phẩm (Mẫu)',
  PRODUCT_PRICE_UPDATED: 'Cập nhật giá sản phẩm',
  PRODUCT_STOCK_UPDATED: 'Điều chỉnh tồn kho',
  PRODUCT_UPDATED: 'Cập nhật sản phẩm',
  PRODUCT_ARCHIVED: 'Lưu trữ sản phẩm',
  USER_ROLE_UPDATED: 'Thay đổi phân quyền',
  ROLE_CHANGED: 'Thay đổi phân quyền',
  ORDER_CANCELLED: 'Hủy đơn hàng',
  RETURN_APPROVED: 'Duyệt yêu cầu đổi/trả',
  RETURN_REFUNDED: 'Hoàn tiền cho khách',
  COD_REMITTED: 'Đối soát tiền COD',
  COD_RECONCILED: 'Đối soát tiền COD',
};

const TARGET_LABELS: Record<string, string> = {
  inventory: 'Tồn kho',
  product: 'Sản phẩm',
  order: 'Đơn hàng',
  user: 'Tài khoản',
  return: 'Đổi trả',
};

const FIELD_LABELS: Record<string, string> = {
  stock: 'Tồn kho',
  available: 'Tồn khả dụng',
  priceVnd: 'Giá bán (đ)',
  role: 'Vai trò',
  status: 'Trạng thái',
  refundedVnd: 'Số tiền hoàn (đ)',
  codStatus: 'Trạng thái COD',
};

function formatDiffLines(before?: Record<string, unknown> | null, after?: Record<string, unknown> | null): string[] {
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  if (keys.length === 0) return ['Không có dữ liệu chi tiết'];
  return keys.map((key) => {
    const label = FIELD_LABELS[key] ?? key;
    const prev = before?.[key];
    const next = after?.[key];
    const fmt = (val: unknown) => (val === undefined || val === null ? '—' : String(val));
    if (prev !== undefined && next !== undefined) return `${label}: ${fmt(prev)} → ${fmt(next)}`;
    if (next !== undefined) return `${label}: ${fmt(next)}`;
    return `${label}: ${fmt(prev)} (đã xóa)`;
  });
}

export default function AuditPage() {
  const [session, setSession, ready] = useStaffSession();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!session || !['owner', 'admin'].includes(session.user.role)) return;
    void adminFetch(`${API}/audit?limit=100`, { cache: 'no-store',
      headers: { Authorization: `Bearer ${session.accessToken}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Không thể tải nhật ký');
        setEntries(((await response.json()) as { items: AuditEntry[] }).items);
      }).catch((error) => setMessage((error as Error).message));
  }, [session]);
  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;
  if (!['owner', 'admin'].includes(session.user.role)) return <div className="admin-card" role="alert">Chỉ chủ shop được xem nhật ký.</div>;
  return <div className="audit-page"><header className="admin-head"><div>
    <span className="eyebrow">Kiểm soát nội bộ</span><h1>Nhật ký thao tác nhạy cảm</h1>
    <p>100 thao tác mới nhất về quyền, giá, tồn kho, hủy đơn, hoàn tiền và COD.</p>
  </div></header>{message && <div className="admin-card" role="alert">{message}</div>}
    <div className="admin-card audit-table-wrap"><div className="table-wrap"><table className="data-table"><thead><tr>
      <th>Thời điểm</th><th>Thao tác</th><th>Người thực hiện</th><th>Đối tượng</th><th>Lý do</th><th>Thay đổi chi tiết</th>
    </tr></thead><tbody>{entries.map((entry) => {
      const actionLabel = ACTION_LABELS[entry.action] ?? entry.action.replaceAll('_', ' ');
      const targetLabel = TARGET_LABELS[entry.targetType] ?? entry.targetType;
      const diffLines = formatDiffLines(entry.before, entry.after);
      return <tr key={entry._id}>
        <td>{new Date(entry.at).toLocaleString('vi-VN')}</td>
        <td><span className={entry.action.startsWith('DEMO_') ? 'audit-action is-demo' : 'audit-action'}>{actionLabel}</span></td>
        <td>{entry.actorId}</td>
        <td><strong>{targetLabel}</strong>: {entry.targetId}</td>
        <td>{entry.reason}</td>
        <td>
          <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '.86rem' }}>
            {diffLines.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </td>
      </tr>;
    })}</tbody></table></div>{entries.length === 0 && <p className="audit-empty">Chưa có thao tác được ghi.</p>}</div>
  </div>;
}
