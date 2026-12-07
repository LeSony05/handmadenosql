'use client';

import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

import React, { useEffect, useMemo, useState } from 'react';
import { formatVnd } from '@handmade/shared-types';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface DashboardData {
  kpis: {
    totalRevenueVnd: number;
    totalOrders: number;
    totalProducts: number;
    totalUsers: number;
    pendingOrdersCount: number;
    lowStockAlertsCount: number;
  };
  monthlyRevenue: Array<{ month: string; revenueVnd: number; orderCount: number }>;
  statusDistribution: Array<{ status: string; count: number }>;
  recentOrders: Array<{
    orderCode: string;
    customerName: string;
    city: string;
    totalVnd: number;
    status: string;
    paymentMethod: string;
    createdAt: string;
  }>;
  lowDyeLotAlerts: Array<{
    productName: string;
    sku: string;
    color: string;
    dyeLot: string;
    stock: number;
  }>;
}

export default function AdminDashboardPage() {
  const [session, setSession, sessionReady] = useStaffSession();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const res = await adminFetch(`${API_BASE}/nosql-lab/dashboard`, { cache: 'no-store' });
      if (res.ok) {
        setData((await res.json()) as DashboardData);
      } else throw new Error(`Không thể tải tổng quan (HTTP ${res.status}).`);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (session) void loadDashboard();
  }, [session]);

  const maxMonthlyRev = useMemo(() => {
    if (!data || data.monthlyRevenue.length === 0) return 1;
    return Math.max(1, ...data.monthlyRevenue.map((m) => m.revenueVnd));
  }, [data]);

  const maxStatusCount = useMemo(() => {
    if (!data) return 1;
    return Math.max(1, ...data.statusDistribution.map((s) => s.count));
  }, [data]);

  if (!sessionReady) return <div className="admin-card" role="status">Đang khôi phục phiên quản trị...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">Executive Overview</span>
          <h1>Tổng quan điều hành Mây &amp; Len</h1>
          <p>Theo dõi doanh thu, tình trạng xưởng chế tác, tồn kho lô nhuộm và cụm 4 CSDL NoSQL.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <a className="btn btn-outline" href="/orders">
            Mở Kanban Xưởng
          </a>
          <button type="button" className="btn btn-primary" onClick={loadDashboard} disabled={loading}>
            {loading ? 'Đang tải...' : 'Làm mới số liệu'}
          </button>
        </div>
      </div>

      {error && <div className="admin-card" role="alert">{error}</div>}
      {!data ? (
        <div className="admin-card">{loading ? 'Đang tổng hợp dữ liệu...' : 'Chưa có số liệu để hiển thị.'}</div>
      ) : (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="kpi-grid">
            <a className="kpi-card" href="/orders">
              <span className="kpi-label">Tổng doanh thu</span>
              <span className="kpi-value money">{formatVnd(data.kpis.totalRevenueVnd)}</span>
              <span className="kpi-sub">{data.kpis.totalOrders} đơn hàng ghi nhận</span>
            </a>
            <a className="kpi-card" href="/orders">
              <span className="kpi-label">Đơn chờ xác nhận</span>
              <span className="kpi-value">{data.kpis.pendingOrdersCount}</span>
              <span className="kpi-sub">Cần điều phối xưởng móc</span>
            </a>
            <a className="kpi-card" href="/products">
              <span className="kpi-label">Danh mục sản phẩm</span>
              <span className="kpi-value">{data.kpis.totalProducts} mẫu</span>
              <span className="kpi-sub">{data.kpis.lowStockAlertsCount} biến thể tồn ≤ 20</span>
            </a>
            <a className="kpi-card" href="/customers">
              <span className="kpi-label">Tài khoản hệ thống</span>
              <span className="kpi-value">{data.kpis.totalUsers}</span>
              <span className="kpi-sub">Khách hàng, Thợ móc &amp; Admin</span>
            </a>
          </div>

          {/* Charts Row: Revenue Bar Chart + Order Status Distribution */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.25fr .75fr', gap: '18px', marginBottom: '20px' }}>
            <section className="admin-card" style={{ marginBottom: 0 }}>
              <div className="admin-card-head">
                <h2>Biểu đồ doanh thu theo tháng</h2>
                <span className="muted" style={{ fontSize: '.82rem' }}>Nguồn: MongoDB (don_hang)</span>
              </div>
              {data.monthlyRevenue.length === 0 ? (
                <p className="muted">Chưa có dữ liệu đơn hàng theo tháng.</p>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '16px', height: '210px', paddingTop: '18px' }}>
                  {data.monthlyRevenue.map((m) => {
                    const heightPct = Math.max(10, Math.round((m.revenueVnd / maxMonthlyRev) * 100));
                    return (
                      <div
                        key={m.month}
                        style={{
                          flex: 1,
                          height: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'flex-end',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <span className="money" style={{ fontSize: '.74rem', fontWeight: 700, color: 'var(--muted)' }}>
                          {Math.round(m.revenueVnd / 1000)}k
                        </span>
                        <div
                          style={{
                            width: '100%',
                            maxWidth: '52px',
                            height: `${heightPct}%`,
                            borderRadius: '10px 10px 4px 4px',
                            background: 'linear-gradient(180deg, var(--coral) 0%, #f08c6c 100%)',
                          }}
                          title={`${m.month}: ${formatVnd(m.revenueVnd)} (${m.orderCount} đơn)`}
                        />
                        <span style={{ fontSize: '.78rem', fontWeight: 600 }}>{m.month}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="admin-card" style={{ marginBottom: 0 }}>
              <div className="admin-card-head">
                <h2>Phân bố 7 trạng thái đơn</h2>
              </div>
              <div style={{ display: 'grid', gap: '10px' }}>
                {data.statusDistribution.map((item) => (
                  <div key={item.status} style={{ display: 'grid', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.82rem' }}>
                      <strong>{item.status}</strong>
                      <span className="muted">{item.count} đơn</span>
                    </div>
                    <div style={{ height: '7px', borderRadius: '999px', background: '#edeae4', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.round((item.count / maxStatusCount) * 100)}%`,
                          height: '100%',
                          borderRadius: '999px',
                          background: item.status === 'COMPLETED' ? '#1e6b52' : item.status === 'CANCELLED' ? '#9ca3af' : 'var(--coral)',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Bottom Row: Recent Orders + Low Dye Lot Alerts */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr .7fr', gap: '18px' }}>
            <section className="admin-card" style={{ marginBottom: 0 }}>
              <div className="admin-card-head">
                <h2>Đơn hàng mới nhất</h2>
                <a className="mini-btn" href="/orders">Quản lý tất cả →</a>
              </div>
              <div className="table-wrap">
                <table className="data-table" style={{ minWidth: '500px' }}>
                  <thead>
                    <tr>
                      <th>Mã đơn</th>
                      <th>Khách hàng</th>
                      <th>Tổng tiền</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentOrders.map((o) => (
                      <tr key={o.orderCode}>
                        <td><strong>{o.orderCode}</strong></td>
                        <td>{o.customerName} {o.city ? `• ${o.city}` : ''}</td>
                        <td className="money">{formatVnd(o.totalVnd)}</td>
                        <td>
                          <span className={`status ${o.status === 'PENDING' ? 'pending' : 'done'}`}>
                            {o.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="admin-card" style={{ marginBottom: 0 }}>
              <div className="admin-card-head">
                <h2>Cảnh báo Lô nhuộm sắp hết</h2>
                <a className="mini-btn" href="/products">Kho →</a>
              </div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {data.lowDyeLotAlerts.map((al) => (
                  <div
                    key={al.sku}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--line)',
                      background: '#faf8f5',
                      fontSize: '.84rem',
                    }}
                  >
                    <span>
                      <strong>{al.productName}</strong>
                      <div className="muted" style={{ fontSize: '.76rem' }}>{al.color} • {al.dyeLot}</div>
                    </span>
                    <span className="status pending">Còn {al.stock}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
