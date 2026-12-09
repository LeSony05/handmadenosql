'use client';

import { adminFetch } from '@/features/admin-session';

import React, { useEffect, useState } from 'react';
import type { AuthSession } from '@handmade/shared-types';
import { getAdminSession, saveAdminSession } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface AdminUserRow {
  id: string;
  fullName: string;
  email: string;
  role: 'customer' | 'artisan' | 'delivery' | 'admin';
  phone: string;
  createdAt: string;
}

export default function AdminCustomersPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadUsers(activeToken: string) {
    const res = await adminFetch(`${API_BASE}/nosql-lab/users`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${activeToken}` },
    }).catch(() => null);
    if (res?.ok) {
      const json = (await res.json()) as { items?: AdminUserRow[] };
      setUsers(json.items ?? []);
    }
  }

  useEffect(() => {
    const saved = getAdminSession();
    setSession(saved);
    if (saved?.user.role === 'admin') {
      void loadUsers(saved.accessToken);
    }
  }, []);

  if (!session || session.user.role !== 'admin') {
    return (
      <StaffLogin
        onLogin={(next) => {
          saveAdminSession(next);
          setSession(next);
          void loadUsers(next.accessToken);
        }}
      />
    );
  }

  async function handleRoleChange(user: AdminUserRow, nextRole: string) {
    setFeedback(null);
    const res = await adminFetch(`${API_BASE}/nosql-lab/users/${user.id}/role`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session!.accessToken}`,
      },
      body: JSON.stringify({ role: nextRole }),
    });
    const json = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) {
      setFeedback(json.message ?? 'Không thể thay đổi vai trò.');
      return;
    }
    setFeedback(`Đã cập nhật vai trò của ${user.fullName} thành ${nextRole.toUpperCase()}.`);
    await loadUsers(session!.accessToken);
  }

  const visible = users.filter((u) => (roleFilter ? u.role === roleFilter : true));

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">MongoDB Collection: nguoi_dung • RBAC</span>
          <h1>Quản lý Khách hàng &amp; Phân quyền RBAC</h1>
          <p>Phân quyền trực tiếp giữa Khách hàng (Customer), Thợ móc len (Artisan) và Quản trị viên (Admin).</p>
        </div>
        <select
          className="admin-search"
          aria-label="Lọc theo vai trò"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          style={{ width: '210px' }}
        >
          <option value="">Tất cả vai trò ({users.length})</option>
          <option value="customer">Customer (Khách hàng)</option>
          <option value="artisan">Artisan (Thợ thủ công)</option>
          <option value="admin">Admin (Quản trị)</option>
        </select>
      </div>

      {feedback ? (
        <div
          role="status"
          style={{
            marginBottom: '18px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: '#e6f4ee',
            color: '#1e6b52',
            fontWeight: 600,
          }}
        >
          {feedback}
        </div>
      ) : null}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Họ tên</th>
              <th>Email</th>
              <th>Vai trò hiện tại</th>
              <th>Ngày tạo</th>
              <th>Đổi quyền RBAC</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((u) => (
              <tr key={u.id}>
                <td><strong>{u.fullName}</strong></td>
                <td className="muted">{u.email}</td>
                <td>
                  <span className={`status ${u.role === 'admin' ? 'done' : 'pending'}`}>
                    {u.role.toUpperCase()}
                  </span>
                </td>
                <td className="muted" style={{ fontSize: '.84rem' }}>
                  {new Date(u.createdAt).toLocaleDateString('vi-VN')}
                </td>
                <td>
                  {u.role === 'admin' ? (
                    <span className="muted" style={{ fontSize: '.82rem', fontWeight: 600 }}>
                      Quản trị duy nhất (Cố định)
                    </span>
                  ) : (
                    <select
                      aria-label={`Đổi quyền cho ${u.fullName}`}
                      value={u.role}
                      onChange={(e) => void handleRoleChange(u, e.target.value)}
                      style={{ height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--line)' }}
                    >
                      <option value="customer">customer</option>
                      <option value="artisan">artisan</option>
                      <option value="delivery">delivery</option>
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
