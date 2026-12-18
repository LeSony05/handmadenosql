'use client';

import { adminFetch } from '@/features/admin-session';

import React, { useEffect, useState } from 'react';
import type { AuthSession, UserRole } from '@handmade/shared-types';
import { getAdminSession, saveAdminSession } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface AdminUserRow {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  phone: string;
  createdAt: string;
}

const staffEndpoints = {
  order_staff: 'order-staff',
  stock_staff: 'stock-staff',
  delivery: 'delivery-staff',
  artisan: 'artisans',
} as const;

export default function AdminCustomersPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [creatingStaff, setCreatingStaff] = useState(false);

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
    if (saved && ['admin', 'owner'].includes(saved.user.role)) {
      void loadUsers(saved.accessToken);
    }
  }, []);

  if (!session || !['admin', 'owner'].includes(session.user.role)) {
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

  async function handleCreateStaff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creatingStaff) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const role = String(data.get('role')) as keyof typeof staffEndpoints;
    if (!(role in staffEndpoints)) return;
    setFeedback(null);
    setCreatingStaff(true);
    try {
      const res = await adminFetch(`${API_BASE}/auth/${staffEndpoints[role]}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session!.accessToken}` },
        body: JSON.stringify({ fullName: data.get('fullName'), email: data.get('email'), password: data.get('password') }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string | string[] };
      if (!res.ok) {
        setFeedback(Array.isArray(json.message) ? json.message.join(', ') : json.message ?? 'Không thể tạo tài khoản nhân viên.');
        return;
      }
      form.reset();
      setFeedback('Đã tạo tài khoản nhân viên.');
      await loadUsers(session!.accessToken);
    } catch (error) {
      setFeedback((error as Error).message || 'Không thể tạo tài khoản nhân viên.');
    } finally {
      setCreatingStaff(false);
    }
  }

  const visible = users.filter((u) => (roleFilter ? u.role === roleFilter : true));

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">MongoDB Collection: nguoi_dung • RBAC</span>
          <h1>Quản lý Khách hàng &amp; Phân quyền RBAC</h1>
          <p>Tạo tài khoản nhân viên và gán vai trò phù hợp cho từng người.</p>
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
          <option value="delivery">Nhân viên giao hàng</option>
          <option value="admin">Admin (Quản trị)</option>
          <option value="owner">Owner (Chủ shop)</option>
          <option value="order_staff">Nhân viên đơn hàng</option>
          <option value="stock_staff">Nhân viên kho</option>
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

      <form className="admin-card" onSubmit={handleCreateStaff} style={{ marginBottom: '18px' }}>
        <h2>Tạo tài khoản nhân viên</h2>
        <div className="form-grid">
          <label className="field">Họ và tên<input name="fullName" minLength={2} required /></label>
          <label className="field">Email<input name="email" type="email" required /></label>
          <label className="field">Mật khẩu ban đầu<input name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
          <label className="field">Vai trò<select name="role" defaultValue="order_staff">
            <option value="order_staff">Nhân viên đơn hàng</option>
            <option value="stock_staff">Nhân viên kho</option>
            <option value="delivery">Nhân viên giao hàng</option>
            <option value="artisan">Thợ thủ công</option>
          </select></label>
        </div>
        <button className="btn btn-primary" type="submit" disabled={creatingStaff}>
          {creatingStaff ? 'Đang tạo...' : 'Tạo tài khoản'}
        </button>
      </form>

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
                  <span className={`status ${['admin', 'owner'].includes(u.role) ? 'done' : 'pending'}`}>
                    {u.role.toUpperCase()}
                  </span>
                </td>
                <td className="muted" style={{ fontSize: '.84rem' }}>
                  {new Date(u.createdAt).toLocaleDateString('vi-VN')}
                </td>
                <td>
                  {['admin', 'owner'].includes(u.role) ? (
                    <span className="muted" style={{ fontSize: '.82rem', fontWeight: 600 }}>
                      Chủ shop (cần quy trình chuyển giao riêng)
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
                      <option value="order_staff">order_staff</option>
                      <option value="stock_staff">stock_staff</option>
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
