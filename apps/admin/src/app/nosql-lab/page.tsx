'use client';

import { adminFetch } from '@/features/admin-session';

import React, { useEffect, useMemo, useState } from 'react';
import { formatVnd } from '@handmade/shared-types';
import { getAdminSession } from '@/features/admin-session';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface RedisKeySnapshot {
  key: string;
  ttlSeconds: number;
  group: 'cart' | 'cache' | 'leaderboard' | 'flashsale' | 'other';
}

interface LeaderboardItem {
  rank: number;
  slug: string;
  name: string;
  priceVnd: number;
  score: number;
}

interface GraphNode {
  id: string;
  label: string;
  type: 'Category' | 'Product' | 'User';
  meta?: string;
}

interface GraphEdge {
  source: string;
  target: string;
  type: string;
}

interface CassandraEvent {
  actorId: string;
  dayBucket: string;
  occurredAt: string;
  actionType: string;
  productSlug: string | null;
  searchQuery: string | null;
}

interface LowDyeLotAlert {
  productSlug: string;
  productName: string;
  sku: string;
  color: string;
  dyeLot: string;
  stock: number;
}

interface NosqlLabOverview {
  generatedAt: string;
  redis: {
    totalKeys: number;
    keys: RedisKeySnapshot[];
    leaderboard: LeaderboardItem[];
  };
  neo4j: {
    engine: 'neo4j' | 'mongodb-fallback';
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
  cassandra: {
    engine: 'cassandra' | 'empty';
    totalEvents: number;
    actionCounts: Record<string, number>;
    recentEvents: CassandraEvent[];
  };
  mongodb: {
    totalProducts: number;
    lowDyeLotAlerts: LowDyeLotAlert[];
    categoryBreakdown: Array<{
      categorySlug: string;
      categoryName: string;
      productCount: number;
      totalStock: number;
    }>;
  };
}

type LabTab = 'neo4j' | 'redis' | 'mongodb' | 'cassandra';

function formatTtl(sec: number): string {
  if (sec <= 0) return 'Không TTL';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default function NosqlLabPage() {
  const [data, setData] = useState<NosqlLabOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LabTab>('neo4j');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [actionFilter, setActionFilter] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);

  async function refreshLab() {
    setLoading(true);
    try {
      const res = await adminFetch(`${API_BASE}/nosql-lab/overview`, { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as NosqlLabOverview;
        setData(json);
        setElapsedSec(0);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshLab();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function handleFlushCache() {
    setNotice(null);
    const admin = getAdminSession();
    const res = await adminFetch(`${API_BASE}/nosql-lab/redis/cache`, {
      method: 'DELETE',
      headers: admin ? { Authorization: `Bearer ${admin.accessToken}` } : undefined,
    });
    if (res.status === 401 || res.status === 403) {
      setNotice('Cần đăng nhập tài khoản Quản trị viên (Admin) để xóa Cache Redis.');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as { deletedCount: number };
      setNotice(`Đã xóa ${json.deletedCount} key cache sản phẩm (cache:*) khỏi Redis.`);
      await refreshLab();
    }
  }

  const graphLayout = useMemo(() => {
    if (!data) return { positions: new Map<string, { x: number; y: number }>(), nodes: [], edges: [] };
    const nodes = data.neo4j.nodes.slice(0, 24);
    const nodeIds = new Set(nodes.map((n) => n.id));
    const edges = data.neo4j.edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target));

    const categories = nodes.filter((n) => n.type === 'Category');
    const products = nodes.filter((n) => n.type === 'Product');
    const users = nodes.filter((n) => n.type === 'User');

    const positions = new Map<string, { x: number; y: number }>();
    const cx = 360;
    const cy = 200;

    categories.forEach((n, i) => {
      const angle = (2 * Math.PI * i) / Math.max(1, categories.length) - Math.PI / 4;
      positions.set(n.id, { x: cx + Math.cos(angle) * 76, y: cy + Math.sin(angle) * 62 });
    });
    products.forEach((n, i) => {
      const angle = (2 * Math.PI * i) / Math.max(1, products.length);
      positions.set(n.id, { x: cx + Math.cos(angle) * 185, y: cy + Math.sin(angle) * 145 });
    });
    users.forEach((n, i) => {
      const angle = (2 * Math.PI * i) / Math.max(1, users.length) + 0.4;
      positions.set(n.id, { x: cx + Math.cos(angle) * 295, y: cy + Math.sin(angle) * 168 });
    });

    return { positions, nodes, edges };
  }, [data]);

  const filteredCassandraEvents = useMemo(() => {
    if (!data) return [];
    return data.cassandra.recentEvents.filter((ev) =>
      actionFilter ? ev.actionType === actionFilter : true,
    );
  }, [data, actionFilter]);

  const maxCatStock = useMemo(() => {
    if (!data) return 1;
    return Math.max(1, ...data.mongodb.categoryBreakdown.map((c) => c.totalStock));
  }, [data]);

  const selectedNodeEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graphLayout.edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id,
    );
  }, [selectedNode, graphLayout.edges]);

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">Polyglot NoSQL Console</span>
          <h1>Trung tâm giám sát 4 CSDL NoSQL</h1>
          <p>Chọn từng cơ sở dữ liệu bên dưới để xem trực tiếp dữ liệu, đồ thị và thời gian tồn tại (TTL).</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline" onClick={handleFlushCache}>
            Xóa Cache Redis
          </button>
          <button type="button" className="btn btn-primary" onClick={refreshLab} disabled={loading}>
            {loading ? 'Đang tải...' : 'Làm mới dữ liệu'}
          </button>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          style={{
            marginBottom: '18px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: '#e6f4ee',
            border: '1px solid #b7e1ce',
            color: '#1e6b52',
            fontWeight: 600,
          }}
        >
          {notice}
        </div>
      ) : null}

      {!data ? (
        <div className="admin-card">Đang kết nối tới cụm 4 cơ sở dữ liệu NoSQL...</div>
      ) : (
        <>
          {/* 4 Clean KPI Cards (clickable to switch active DB view) */}
          <div className="kpi-grid">
            <button
              type="button"
              className={`kpi-card ${activeTab === 'neo4j' ? 'active' : ''}`}
              onClick={() => setActiveTab('neo4j')}
            >
              <span className="kpi-label">Neo4j Graph</span>
              <span className="kpi-value">{data.neo4j.nodes.length} nút</span>
              <span className="kpi-sub">{data.neo4j.edges.length} quan hệ • {data.neo4j.engine}</span>
            </button>

            <button
              type="button"
              className={`kpi-card ${activeTab === 'redis' ? 'active' : ''}`}
              onClick={() => setActiveTab('redis')}
            >
              <span className="kpi-label">Redis Key-Value</span>
              <span className="kpi-value">{data.redis.totalKeys} keys</span>
              <span className="kpi-sub">TTL đếm ngược &amp; ZSET Leaderboard</span>
            </button>

            <button
              type="button"
              className={`kpi-card ${activeTab === 'mongodb' ? 'active' : ''}`}
              onClick={() => setActiveTab('mongodb')}
            >
              <span className="kpi-label">MongoDB Document</span>
              <span className="kpi-value">{data.mongodb.totalProducts} sản phẩm</span>
              <span className="kpi-sub">{data.mongodb.lowDyeLotAlerts.length} cảnh báo lô nhuộm</span>
            </button>

            <button
              type="button"
              className={`kpi-card ${activeTab === 'cassandra' ? 'active' : ''}`}
              onClick={() => setActiveTab('cassandra')}
            >
              <span className="kpi-label">Cassandra Time-Series</span>
              <span className="kpi-value">{data.cassandra.totalEvents} log</span>
              <span className="kpi-sub">Partition (actor_id, day_bucket)</span>
            </button>
          </div>

          {/* Focused Tab Bar */}
          <div className="tab-bar" role="tablist" aria-label="Chọn cơ sở dữ liệu">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'neo4j'}
              className={`tab-btn ${activeTab === 'neo4j' ? 'active' : ''}`}
              onClick={() => setActiveTab('neo4j')}
            >
              Đồ thị Neo4j
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'redis'}
              className={`tab-btn ${activeTab === 'redis' ? 'active' : ''}`}
              onClick={() => setActiveTab('redis')}
            >
              Redis Keys &amp; Leaderboard
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mongodb'}
              className={`tab-btn ${activeTab === 'mongodb' ? 'active' : ''}`}
              onClick={() => setActiveTab('mongodb')}
            >
              MongoDB Kho &amp; Lô nhuộm
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cassandra'}
              className={`tab-btn ${activeTab === 'cassandra' ? 'active' : ''}`}
              onClick={() => setActiveTab('cassandra')}
            >
              Cassandra Nhật ký
            </button>
          </div>

          {/* TAB 1: NEO4J GRAPH */}
          {activeTab === 'neo4j' ? (
            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>Đồ thị quan hệ sản phẩm &amp; danh mục ({data.neo4j.engine})</h2>
                  <span className="muted" style={{ fontSize: '.84rem' }}>
                    Bấm vào bất kỳ nút nào trên đồ thị để xem chi tiết các cạnh liên kết.
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '14px', fontSize: '.8rem', alignItems: 'center' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#d97706' }} /> Danh mục
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#d95d39' }} /> Sản phẩm
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#18181b' }} /> Khách hàng
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: '18px', alignItems: 'start' }}>
                <div
                  style={{
                    borderRadius: '14px',
                    border: '1px solid var(--line)',
                    background: '#faf8f5',
                    overflow: 'hidden',
                  }}
                >
                  <svg viewBox="0 0 720 400" style={{ width: '100%', height: '400px', display: 'block' }}>
                    {graphLayout.edges.map((edge, idx) => {
                      const p1 = graphLayout.positions.get(edge.source);
                      const p2 = graphLayout.positions.get(edge.target);
                      if (!p1 || !p2) return null;
                      const isHighlighted =
                        selectedNode &&
                        (edge.source === selectedNode.id || edge.target === selectedNode.id);
                      const strokeColor =
                        edge.type === 'PURCHASED'
                          ? '#1e6b52'
                          : edge.type === 'VIEWED'
                            ? '#2563eb'
                            : edge.type === 'SIMILAR_TO'
                              ? '#d95d39'
                              : '#d6d0c8';
                      return (
                        <line
                          key={`${edge.source}-${edge.target}-${idx}`}
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={strokeColor}
                          strokeWidth={isHighlighted ? 2.6 : 1.2}
                          strokeOpacity={selectedNode ? (isHighlighted ? 0.95 : 0.2) : 0.65}
                        />
                      );
                    })}

                    {graphLayout.nodes.map((node) => {
                      const pos = graphLayout.positions.get(node.id);
                      if (!pos) return null;
                      const fill =
                        node.type === 'Category'
                          ? '#d97706'
                          : node.type === 'User'
                            ? '#18181b'
                            : '#d95d39';
                      const radius = node.type === 'Category' ? 16 : node.type === 'User' ? 12 : 10;
                      const isSelected = selectedNode?.id === node.id;
                      const shortLabel =
                        node.label.length > 15 ? `${node.label.slice(0, 14)}…` : node.label;
                      return (
                        <g
                          key={node.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setSelectedNode(node)}
                        >
                          <circle
                            cx={pos.x}
                            cy={pos.y}
                            r={isSelected ? radius + 4 : radius}
                            fill={fill}
                            stroke={isSelected ? '#18181b' : '#ffffff'}
                            strokeWidth={isSelected ? 3 : 2}
                          />
                          <text
                            x={pos.x}
                            y={pos.y + radius + 13}
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight={node.type === 'Category' || isSelected ? '700' : '500'}
                            fill="#18181b"
                          >
                            {shortLabel}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Right-hand Clean Node Inspector */}
                <aside
                  style={{
                    padding: '16px',
                    borderRadius: '14px',
                    border: '1px solid var(--line)',
                    background: '#faf8f5',
                    display: 'grid',
                    gap: '10px',
                  }}
                >
                  <strong style={{ fontSize: '.92rem' }}>Chi tiết nút đã chọn</strong>
                  {selectedNode ? (
                    <>
                      <span className="status done" style={{ width: 'fit-content' }}>
                        {selectedNode.type}
                      </span>
                      <div style={{ fontWeight: 700, fontSize: '1rem' }}>{selectedNode.label}</div>
                      <code style={{ fontSize: '.78rem', color: 'var(--muted)' }}>{selectedNode.id}</code>
                      <div style={{ fontSize: '.84rem', paddingTop: '8px', borderTop: '1px solid var(--line)' }}>
                        <strong>{selectedNodeEdges.length} liên kết trực tiếp:</strong>
                        <ul style={{ margin: '8px 0 0', paddingLeft: '18px', display: 'grid', gap: '4px' }}>
                          {selectedNodeEdges.slice(0, 6).map((e, i) => (
                            <li key={i} style={{ fontSize: '.78rem', color: 'var(--muted)' }}>
                              {e.type} → {(e.source === selectedNode.id ? e.target : e.source).split(':')[1]}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </>
                  ) : (
                    <p className="muted" style={{ fontSize: '.84rem', margin: 0 }}>
                      Bấm vào một nút Danh mục, Sản phẩm hoặc Khách hàng bên trái để làm nổi bật các
                      quan hệ trực tiếp.
                    </p>
                  )}
                </aside>
              </div>
            </section>
          ) : null}

          {/* TAB 2: REDIS LIVE KEYS & LEADERBOARD */}
          {activeTab === 'redis' ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr .8fr', gap: '18px', alignItems: 'start' }}>
              <section className="admin-card" style={{ marginBottom: 0 }}>
                <div className="admin-card-head">
                  <h2>Key đang sống &amp; TTL đếm ngược ({data.redis.totalKeys})</h2>
                </div>
                <div className="table-wrap">
                  <table className="data-table" style={{ minWidth: '460px' }}>
                    <thead>
                      <tr>
                        <th>Nhóm</th>
                        <th>Redis Key</th>
                        <th>TTL còn lại</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.redis.keys.map((item) => {
                        const liveTtl = item.ttlSeconds > 0 ? Math.max(0, item.ttlSeconds - elapsedSec) : 0;
                        return (
                          <tr key={item.key}>
                            <td>
                              <span className="status done">{item.group}</span>
                            </td>
                            <td>
                              <code style={{ fontSize: '.82rem' }}>{item.key}</code>
                            </td>
                            <td style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
                              {formatTtl(liveTtl)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="admin-card" style={{ marginBottom: 0 }}>
                <div className="admin-card-head">
                  <h2>Top sản phẩm hot (ZSET)</h2>
                </div>
                <div style={{ display: 'grid', gap: '10px' }}>
                  {data.redis.leaderboard.map((item) => (
                    <div
                      key={item.slug}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: '1px solid var(--line)',
                        background: '#faf8f5',
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: '.88rem' }}>
                          0{item.rank}. {item.name}
                        </strong>
                        <div className="muted" style={{ fontSize: '.78rem' }}>
                          {formatVnd(item.priceVnd)}
                        </div>
                      </div>
                      <span className="status done">{item.score} điểm</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {/* TAB 3: MONGODB STOCK & LOW DYE-LOT */}
          {activeTab === 'mongodb' ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px', alignItems: 'start' }}>
              <section className="admin-card" style={{ marginBottom: 0 }}>
                <div className="admin-card-head">
                  <h2>Phân bổ tồn kho theo danh mục</h2>
                </div>
                <div style={{ display: 'grid', gap: '14px' }}>
                  {data.mongodb.categoryBreakdown.map((cat) => (
                    <div key={cat.categorySlug} style={{ display: 'grid', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.88rem' }}>
                        <strong>
                          {cat.categoryName} ({cat.productCount} mẫu)
                        </strong>
                        <span className="muted">{cat.totalStock} tồn kho</span>
                      </div>
                      <div style={{ height: '8px', borderRadius: '999px', background: '#edeae4', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.round((cat.totalStock / maxCatStock) * 100)}%`,
                            height: '100%',
                            background: 'var(--coral)',
                            borderRadius: '999px',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="admin-card" style={{ marginBottom: 0 }}>
                <div className="admin-card-head">
                  <h2>Cảnh báo biến thể sắp hết Lô nhuộm (≤ 20)</h2>
                </div>
                <div style={{ display: 'grid', gap: '8px' }}>
                  {data.mongodb.lowDyeLotAlerts.slice(0, 8).map((al) => (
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
                        fontSize: '.85rem',
                      }}
                    >
                      <span>
                        <strong>{al.productName}</strong> — {al.color} (<code>{al.dyeLot}</code>)
                      </span>
                      <span className="status pending">Còn {al.stock}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {/* TAB 4: CASSANDRA STREAM */}
          {activeTab === 'cassandra' ? (
            <section className="admin-card">
              <div className="admin-card-head">
                <div>
                  <h2>Nhật ký chuỗi thời gian ({data.cassandra.totalEvents})</h2>
                  <span className="muted" style={{ fontSize: '.82rem' }}>
                    Bảng <code>handmade_activity.hoat_dong_nguoi_dung_theo_ngay</code>
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {['', 'VIEW', 'SEARCH', 'ADD_TO_CART', 'ORDER'].map((act) => (
                    <button
                      key={act || 'ALL'}
                      type="button"
                      className={actionFilter === act ? 'btn btn-primary' : 'mini-btn'}
                      onClick={() => setActionFilter(act)}
                    >
                      {act || 'Tất cả'} ({act ? data.cassandra.actionCounts[act] ?? 0 : data.cassandra.totalEvents})
                    </button>
                  ))}
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Thời gian (Clustering)</th>
                      <th>Actor (Partition)</th>
                      <th>Ngày (Partition)</th>
                      <th>Hành động</th>
                      <th>Sản phẩm / Từ khóa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCassandraEvents.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center' }} className="muted">
                          Chưa có sự kiện nào ghi nhận trên Cloud Cassandra.
                        </td>
                      </tr>
                    ) : (
                      filteredCassandraEvents.map((ev, idx) => (
                        <tr key={`${ev.actorId}-${ev.occurredAt}-${idx}`}>
                          <td style={{ fontVariantNumeric: 'tabular-nums', fontSize: '.84rem' }}>
                            {new Date(ev.occurredAt).toLocaleString('vi-VN')}
                          </td>
                          <td><code>{ev.actorId}</code></td>
                          <td><code>{ev.dayBucket}</code></td>
                          <td><span className="status done">{ev.actionType}</span></td>
                          <td>{ev.productSlug ?? ev.searchQuery ?? '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
