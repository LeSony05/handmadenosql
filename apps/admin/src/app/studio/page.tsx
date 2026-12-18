'use client';

import React, { useEffect, useState } from 'react';
import { StudioProjectSchema, type ProductSummary, type StudioProject } from '@handmade/shared-types';
import { adminFetch } from '@/features/admin-session';
import { listAdminProducts } from '@/features/products/products-admin-api';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

function projectFromForm(data: FormData) {
  const sizeNumbers = (size: 'S' | 'M' | 'L') => Number(data.get(`skeins-${size}`));
  const sizeHours = (size: 'S' | 'M' | 'L') => String(data.get(`hours-${size}`) ?? '');
  return StudioProjectSchema.safeParse({
    id: String(data.get('id') ?? ''), name: String(data.get('name') ?? ''),
    tagline: String(data.get('tagline') ?? ''),
    baseSkeins: { S: sizeNumbers('S'), M: sizeNumbers('M'), L: sizeNumbers('L') },
    estimatedHours: { S: sizeHours('S'), M: sizeHours('M'), L: sizeHours('L') },
    yarnWeightGrams: Number(data.get('yarnWeightGrams')),
    maxColors: Number(data.get('maxColors')),
    recommendedHookMm: String(data.get('recommendedHookMm') ?? ''),
    recommendedToolSlug: String(data.get('recommendedToolSlug') ?? ''),
    active: data.get('active') === 'on',
    sortOrder: Number(data.get('sortOrder')),
  });
}

export default function StudioAdminPage() {
  const [session, setSession, ready] = useStaffSession();
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [tools, setTools] = useState<ProductSummary[]>([]);
  const [editing, setEditing] = useState<StudioProject | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const allowed = session && ['admin', 'owner'].includes(session.user.role);

  async function load() {
    const response = await adminFetch(`${API}/studio-projects/admin`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Không tải được các mẫu phối len.');
    setProjects(((await response.json()) as { items: StudioProject[] }).items);
  }

  useEffect(() => {
    if (!allowed) return;
    void load().catch((error) => setFeedback((error as Error).message));
    void listAdminProducts(undefined, session.accessToken).then(({ items }) =>
      setTools(items.filter((product) => product.productType === 'tool' || product.categorySlug === 'dung-cu'))
    ).catch(() => setTools([]));
  }, [session]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = projectFromForm(new FormData(event.currentTarget));
    if (!parsed.success) { setFeedback(parsed.error.issues[0]?.message ?? 'Kiểm tra lại thông tin mẫu.'); return; }
    const { id, ...fields } = parsed.data;
    setBusy(true); setFeedback('');
    try {
      const response = await adminFetch(`${API}/studio-projects${editing ? `/${encodeURIComponent(editing.id)}` : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing ? fields : parsed.data),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { message?: string | string[] };
        throw new Error(Array.isArray(result.message) ? result.message.join(', ') : result.message ?? 'Không lưu được mẫu phối len.');
      }
      await load();
      setShowForm(false); setEditing(null);
      setFeedback(editing ? 'Đã cập nhật mẫu phối len.' : 'Đã thêm mẫu phối len.');
    } catch (error) { setFeedback((error as Error).message); }
    finally { setBusy(false); }
  }

  async function toggleActive(project: StudioProject) {
    setBusy(true); setFeedback('');
    try {
      const response = await adminFetch(`${API}/studio-projects/${encodeURIComponent(project.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !project.active }),
      });
      if (!response.ok) throw new Error('Không đổi được trạng thái mẫu.');
      await load();
      setFeedback(project.active ? 'Đã ẩn mẫu khỏi website.' : 'Đã mở lại mẫu trên website.');
    } catch (error) { setFeedback((error as Error).message); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên quản trị...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;
  if (!allowed) return <div className="admin-card" role="alert">Chỉ quản trị viên được chỉnh Xưởng phối len.</div>;

  return <div className="studio-admin">
    <header className="admin-head"><div><span className="eyebrow">Cấu hình trải nghiệm mua sắm</span>
      <h1>Xưởng phối len</h1><p>Quản lý mẫu, định mức nguyên liệu và gợi ý dụng cụ hiển thị trên website.</p></div>
      <button type="button" className="btn btn-primary" onClick={() => { setEditing(null); setShowForm(true); setFeedback(''); }}>+ Thêm mẫu</button>
    </header>
    <div className="admin-card studio-admin-explain">
      <strong>Khách dùng tính năng này thế nào?</strong>
      <p>Khách chọn mẫu và cỡ, phối màu len đang còn hàng, xem số cuộn và giá dự kiến rồi thêm nguyên liệu vào giỏ. Đây là ước tính vật liệu, không phải đơn đặt làm riêng.</p>
      <p>Màu, giá, tồn kho và SKU len vẫn chỉnh tại <a href="/products">Sản phẩm &amp; Kho</a>. Xưởng chỉ hiện biến thể len có màu và đúng trọng lượng của mẫu.</p>
    </div>
    {feedback && <div className="admin-card" role="status">{feedback}</div>}
    {showForm && <form key={editing?.id ?? 'new'} className="admin-card studio-admin-form" onSubmit={(event) => void save(event)}>
      <div className="admin-card-head"><h2>{editing ? `Chỉnh mẫu: ${editing.name}` : 'Thêm mẫu phối len'}</h2>
        <button type="button" className="btn btn-outline" onClick={() => { setShowForm(false); setEditing(null); }}>Đóng</button></div>
      <div className="studio-admin-fields">
        <label>Mã mẫu<input name="id" required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={Boolean(editing)} defaultValue={editing?.id ?? ''} placeholder="khan-choang" /></label>
        <label>Thứ tự hiển thị<input name="sortOrder" type="number" min={0} max={999} required defaultValue={editing?.sortOrder ?? projects.length} /></label>
        <label className="studio-wide">Tên mẫu<input name="name" required maxLength={120} defaultValue={editing?.name ?? ''} placeholder="Khăn choàng len" /></label>
        <label className="studio-wide">Mô tả ngắn<input name="tagline" required maxLength={240} defaultValue={editing?.tagline ?? ''} placeholder="Mô tả để khách chọn mẫu" /></label>
        <label>Trọng lượng mỗi cuộn (g)<input name="yarnWeightGrams" type="number" min={25} max={500} required defaultValue={editing?.yarnWeightGrams ?? 125} /></label>
        <label>Số màu tối đa<input name="maxColors" type="number" min={1} max={8} required defaultValue={editing?.maxColors ?? 4} /></label>
        {(['S', 'M', 'L'] as const).map((size) => <React.Fragment key={size}>
          <label>Số cuộn cỡ {size}<input name={`skeins-${size}`} type="number" min={1} max={100} required defaultValue={editing?.baseSkeins[size] ?? (size === 'S' ? 2 : size === 'M' ? 3 : 4)} /></label>
          <label>Thời gian cỡ {size}<input name={`hours-${size}`} required maxLength={80} defaultValue={editing?.estimatedHours[size] ?? ''} placeholder="Ví dụ: 4 – 5 giờ" /></label>
        </React.Fragment>)}
        <label>Gợi ý cỡ kim móc<input name="recommendedHookMm" required maxLength={100} defaultValue={editing?.recommendedHookMm ?? ''} placeholder="Kim móc 4.0mm" /></label>
        <label>Dụng cụ đi kèm<select name="recommendedToolSlug" defaultValue={editing?.recommendedToolSlug ?? ''}>
          <option value="">Tự chọn dụng cụ còn hàng</option>
          {tools.map((tool) => <option key={tool.slug} value={tool.slug}>{tool.name}</option>)}
        </select></label>
        <label className="studio-admin-check"><input name="active" type="checkbox" defaultChecked={editing?.active ?? true} /> Hiển thị trên website</label>
      </div>
      <div className="studio-admin-actions"><button className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu mẫu'}</button></div>
    </form>}
    <div className="studio-admin-list">
      {projects.map((project) => <article className="admin-card studio-admin-project" key={project.id}>
        <div><div className="studio-admin-project-top"><h2>{project.name}</h2><span className={`status ${project.active ? 'done' : 'pending'}`}>{project.active ? 'Đang hiển thị' : 'Đã ẩn'}</span></div>
          <p>{project.tagline}</p><small>Mã: {project.id} · {project.yarnWeightGrams}g/cuộn · tối đa {project.maxColors} màu</small>
          <div className="studio-admin-sizes">{(['S', 'M', 'L'] as const).map((size) => <span key={size}>Cỡ {size}: <strong>{project.baseSkeins[size]} cuộn</strong> · {project.estimatedHours[size]}</span>)}</div>
          <small>Dụng cụ: {project.recommendedHookMm}{project.recommendedToolSlug ? ` · ${project.recommendedToolSlug}` : ' · tự chọn'}</small></div>
        <div className="studio-admin-project-actions"><button type="button" className="btn btn-outline" onClick={() => { setEditing(project); setShowForm(true); setFeedback(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Chỉnh sửa</button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void toggleActive(project)}>{project.active ? 'Ẩn mẫu' : 'Mở lại'}</button></div>
      </article>)}
    </div>
  </div>;
}
