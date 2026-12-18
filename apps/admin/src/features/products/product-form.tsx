'use client';

import React, { useEffect, useState } from 'react';
import { resolveAdminImageUrl, useAdminWebUrl } from '../admin-web-url';
import {
  CreateProductInputSchema,
  type CategorySummary,
  type CreateProductInput,
  type ProductDetail,
  type ProductType,
  type ProductVariant,
  type ProductSummary,
  type ProductStatus,
  type VisualTheme,
} from '@handmade/shared-types';

const CATEGORY_LABELS: Record<string, string> = {
  'len-soi': 'Len sợi',
  'bo-kit-diy': 'Bộ kit DIY',
  handmade: 'Handmade',
  'dung-cu': 'Dụng cụ',
};

export interface ProductFormProps {
  initialProduct?: ProductSummary | ProductDetail | null;
  categories?: CategorySummary[];
  onSubmit: (payload: CreateProductInput & { changeReason?: string }) => void | Promise<void>;
  onCancel?: () => void;
  accessToken?: string;
}

type VariantFields = Omit<ProductVariant, 'stock' | 'priceVnd'> & { stock: string; priceVnd: string };
const defaultVariant: VariantFields = {
  sku: '', color: 'Cam san hô', weightOrSize: '125g', stock: '24', priceVnd: '',
};

function ProductImagePreview({ url, index, webUrl }: { url: string; index: number; webUrl: string }) {
  const [failed, setFailed] = useState(false);
  const src = resolveAdminImageUrl(url, webUrl);
  return src && !failed ? <img src={src} alt={`Ảnh sản phẩm ${index + 1}`} width={100} height={100}
    style={{ objectFit: 'cover' }} onError={() => setFailed(true)} />
    : <div role="img" aria-label={`Ảnh sản phẩm ${index + 1} không tải được`}
      style={{ width: 100, height: 100, display: 'grid', placeItems: 'center', textAlign: 'center', fontSize: 12,
        border: '1px solid var(--line)', borderRadius: 8, color: 'var(--muted)' }}>Ảnh không tải được</div>;
}

export function ProductForm({ initialProduct, categories, onSubmit, onCancel, accessToken }: ProductFormProps) {
  const webUrl = useAdminWebUrl();
  const [code, setCode] = useState(initialProduct?.code ?? '');
  const [slug, setSlug] = useState(initialProduct?.slug ?? '');
  const [name, setName] = useState(initialProduct?.name ?? '');
  const [categorySlug, setCategorySlug] = useState(initialProduct?.categorySlug ?? 'len-soi');
  const [priceVndInput, setPriceVndInput] = useState(
    initialProduct ? String(initialProduct.priceVnd) : '',
  );
  const [stockInput, setStockInput] = useState(initialProduct ? String(initialProduct.stock) : '');
  const [changeReason, setChangeReason] = useState('');
  const [lowStockInput, setLowStockInput] = useState(String(initialProduct?.lowStockThreshold ?? 5));
  const [status, setStatus] = useState<ProductStatus>(initialProduct?.status ?? 'active');
  const [imageUrls, setImageUrls] = useState<string[]>(initialProduct?.imageUrls ?? (initialProduct?.imageUrl ? [initialProduct.imageUrl] : []));
  const [uploading, setUploading] = useState(false);
  const [visualTheme, setVisualTheme] = useState<VisualTheme>(
    initialProduct?.visualTheme ?? 'coral',
  );
  const [productType, setProductType] = useState<ProductType | ''>(initialProduct?.productType ?? '');
  const [variants, setVariants] = useState<VariantFields[]>([defaultVariant]);
  const [attributes, setAttributes] = useState<Record<string, unknown>>({});
  const [chartPdfUrl, setChartPdfUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const category = categories?.find((entry) => entry.slug === categorySlug);
  const duplicateSkus = variants.map((variant, index) => variant.sku.trim() || `${code.trim() || 'SKU'}-V${index + 1}`)
    .filter((sku, index, all) => all.indexOf(sku) !== index);

  useEffect(() => {
    setCode(initialProduct?.code ?? '');
    setSlug(initialProduct?.slug ?? '');
    setName(initialProduct?.name ?? '');
    setCategorySlug(initialProduct?.categorySlug ?? 'len-soi');
    setPriceVndInput(initialProduct ? String(initialProduct.priceVnd) : '');
    setStockInput(initialProduct ? String(initialProduct.stock) : '');
    setLowStockInput(String(initialProduct?.lowStockThreshold ?? 5));
    setStatus(initialProduct?.status ?? 'active');
    setImageUrls(initialProduct?.imageUrls?.length ? initialProduct.imageUrls : initialProduct?.imageUrl ? [initialProduct.imageUrl] : []);
    setVisualTheme(initialProduct?.visualTheme ?? 'coral');
    setProductType(initialProduct?.productType ?? '');
    const detail = initialProduct && 'variants' in initialProduct ? initialProduct : null;
    setAttributes(detail?.attributes ?? {});
    setChartPdfUrl(detail?.kitResources?.chartPdfUrl ?? '');
    setVideoUrl(detail?.kitResources?.videoUrl ?? '');
    setVariants(detail
      ? detail.variants.map((variant) => ({
          ...variant, stock: String(variant.stock), priceVnd: String(variant.priceVnd),
        }))
      : [{ ...defaultVariant, stock: initialProduct ? String(initialProduct.stock) : '24' }]);
    setErrorMessage(null);
  }, [initialProduct]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const priceVnd = priceVndInput.trim() === '' ? Number.NaN : Number(priceVndInput);
    const stock = stockInput.trim() === '' ? Number.NaN : Number(stockInput);
    const detail = initialProduct && 'variants' in initialProduct ? initialProduct : null;

    const candidate = {
      code: code.trim(),
      slug: slug.trim(),
      name: name.trim(),
      categorySlug,
      categoryName: category?.name ?? CATEGORY_LABELS[categorySlug] ?? categorySlug,
      productType: productType || undefined,
      priceVnd,
      stock,
      lowStockThreshold: Number(lowStockInput),
      status,
      visualTheme,
      featured: initialProduct?.featured ?? false,
      ratingAverage: initialProduct?.ratingAverage ?? 4.9,
      ratingCount: initialProduct?.ratingCount ?? 0,
      imageUrl: imageUrls[0],
      imageUrls,
      tag: initialProduct?.tag,
      compareAtPriceVnd: initialProduct?.compareAtPriceVnd,
      shortDescription: detail?.shortDescription ?? '',
      descriptionTitle: detail?.descriptionTitle ?? name.trim(),
      descriptionParagraphs: detail?.descriptionParagraphs ?? [],
      recommendedUses: detail?.recommendedUses ?? [],
      careInstructions: detail?.careInstructions ?? [],
      benefits: detail?.benefits ?? [],
      specifications: detail?.specifications ?? [{ label: 'Mã sản phẩm', value: code.trim() }],
      attributes: Object.fromEntries(Object.entries(attributes).filter(([, value]) => value !== '')),
      kitResources: {
        chartPdfUrl: chartPdfUrl.trim() || undefined,
        videoUrl: videoUrl.trim() || undefined,
      },
      variants: variants.map((variant, index) => ({
        ...variant,
        sku: variant.sku.trim() || `${code.trim() || 'SKU'}-V${index + 1}`,
        dyeLot: variant.dyeLot?.trim() || undefined,
        stock: variant.stock.trim() ? Number(variant.stock) : Number.NaN,
        priceVnd: variant.priceVnd.trim() ? Number(variant.priceVnd) : priceVnd,
      })),
    };

    const parsed = CreateProductInputSchema.safeParse(candidate);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setErrorMessage(firstIssue?.message ?? 'Dữ liệu sản phẩm không hợp lệ');
      return;
    }

    if (initialProduct && changeReason.trim().length < 10) {
      setErrorMessage('Cần ghi lý do chỉnh sửa tối thiểu 10 ký tự');
      return;
    }
    await onSubmit({ ...parsed.data, ...(initialProduct ? { changeReason: changeReason.trim() } : {}) });
  }

  function editVariant(index: number, changes: Partial<VariantFields>) {
    setVariants((current) => current.map((variant, id) => id === index ? { ...variant, ...changes } : variant));
  }

  async function uploadImages(files: FileList | null) {
    if (!files?.length) return;
    if (!accessToken) { setErrorMessage('Cần đăng nhập quản trị để tải ảnh'); return; }
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (imageUrls.length >= 12) throw new Error('Tối đa 12 ảnh cho mỗi sản phẩm');
        const body = new FormData(); body.set('purpose', 'product'); body.set('file', file);
        const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1'}/uploads/images`, {
          method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? 'Tải ảnh thất bại');
        setImageUrls((current) => [...current, result.url]);
      }
    } catch (error) { setErrorMessage((error as Error).message); }
    finally { setUploading(false); }
  }

  function moveImage(index: number, target: number) {
    setImageUrls((current) => { const next = [...current]; const [item] = next.splice(index, 1); next.splice(target, 0, item!); return next; });
  }

  return (
    <form className="admin-card" onSubmit={handleSubmit} noValidate>
      <div className="admin-card-head">
        <h2>{initialProduct ? `Chỉnh sửa: ${initialProduct.name}` : 'Thêm sản phẩm mới'}</h2>
        {onCancel ? (
          <button type="button" className="mini-btn" onClick={onCancel}>
            Đóng
          </button>
        ) : null}
      </div>

      {errorMessage ? (
        <div
          role="alert"
          style={{
            marginBottom: '16px',
            padding: '12px 14px',
            borderRadius: '12px',
            background: '#ffe4e4',
            color: 'var(--danger)',
            fontWeight: 700,
            fontSize: '.86rem',
          }}
        >
          {errorMessage}
        </div>
      ) : null}
      {duplicateSkus.length > 0 && <p role="alert" style={{ color: 'var(--danger)' }}>SKU trùng: {Array.from(new Set(duplicateSkus)).join(', ')}</p>}

      <div className="form-grid">
        <div className="field">
          <label htmlFor="admin-product-code">Mã sản phẩm</label>
          <input
            id="admin-product-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="LEN-001"
          />
        </div>
        <div className="field">
          <label htmlFor="admin-product-slug">Slug</label>
          <input
            id="admin-product-slug"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="len-milk-cotton-125g"
          />
        </div>
        <div className="field">
          <label htmlFor="admin-product-name">Tên sản phẩm</label>
          <input
            id="admin-product-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Len Milk Cotton 125g"
          />
        </div>
        <div className="field">
          <label htmlFor="admin-product-category">Danh mục</label>
          <select
            id="admin-product-category"
            value={categorySlug}
            onChange={(e) => setCategorySlug(e.target.value)}
          >
            {(categories?.length ? categories : Object.entries(CATEGORY_LABELS).map(([slug, name]) => ({ slug, name })))
              .map(({ slug: option, name: label }) => <option value={option} key={option}>{label}</option>)}
          </select>
        </div>
        <label className="field">Loại sản phẩm
          <select value={productType} onChange={(event) => setProductType(event.target.value as ProductType | '')}>
            <option value="">Theo danh mục mặc định</option>
            <option value="yarn">Len sợi</option><option value="tool">Dụng cụ</option>
            <option value="handmade">Handmade</option><option value="kit">Bộ kit DIY</option>
          </select>
        </label>
        <div className="field">
          <label htmlFor="admin-product-price">Giá bán (VND)</label>
          <input
            id="admin-product-price"
            type="number"
            step="1000"
            value={priceVndInput}
            onChange={(e) => setPriceVndInput(e.target.value)}
            placeholder="68000"
          />
        </div>
        <div className="field">
          <label htmlFor="admin-product-stock">Tồn kho tổng</label>
          <input
            id="admin-product-stock"
            type="number"
            value={stockInput}
            onChange={(e) => setStockInput(e.target.value)}
            placeholder="124"
          />
        </div>
        <label className="field">Ngưỡng sắp hết hàng<input type="number" min="0" value={lowStockInput}
          onChange={(event) => setLowStockInput(event.target.value)} /></label>
        <label className="field">Trạng thái
          <select value={status} onChange={(event) => setStatus(event.target.value as ProductStatus)}>
            <option value="active">Đang bán</option><option value="draft">Bản nháp</option>
            <option value="archived">Lưu trữ</option><option value="discontinued">Ngừng bán</option>
          </select>
        </label>
        {category?.attributeTemplate?.map(({ key, label, type, options, required }) => {
          const value = String(attributes[key] ?? '');
          const change = (raw: string) => setAttributes((current) => ({
            ...current,
            [key]: raw === '' ? '' : type === 'number' ? Number(raw) : type === 'boolean' ? raw === 'true' : raw,
          }));
          return (
            <label className="field" key={key}>{label}{required ? ' *' : ''}
              {type === 'select' || type === 'boolean' ? (
                <select value={value} onChange={(event) => change(event.target.value)}>
                  <option value="">Chọn giá trị</option>
                  {type === 'boolean' ? (
                    <><option value="true">Có</option><option value="false">Không</option></>
                  ) : options?.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : <input type={type === 'number' ? 'number' : 'text'} value={value} onChange={(event) => change(event.target.value)} />}
            </label>
          );
        })}
        {(productType === 'kit' || (!productType && categorySlug === 'bo-kit-diy')) && (
          <>
            <label className="field">Link chart móc PDF
              <input type="url" value={chartPdfUrl} onChange={(event) => setChartPdfUrl(event.target.value)} />
            </label>
            <label className="field">Link video hướng dẫn
              <input type="url" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} />
            </label>
          </>
        )}
      </div>
      <section aria-label="Ảnh sản phẩm">
        <h3>Ảnh sản phẩm</h3>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Tải ảnh sản phẩm"
          disabled={uploading} onChange={(event) => { void uploadImages(event.target.files); event.target.value = ''; }} />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
          {imageUrls.map((url, index) => <div key={`${url}-${index}`} draggable
            onDragStart={(event) => event.dataTransfer.setData('text/plain', String(index))}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => { event.preventDefault(); moveImage(Number(event.dataTransfer.getData('text/plain')), index); }}>
            <ProductImagePreview url={url} index={index} webUrl={webUrl} />
            <div><button type="button" className="mini-btn" onClick={() => moveImage(index, 0)} disabled={index === 0}>Ảnh bìa</button>
              <button type="button" className="mini-btn" onClick={() => setImageUrls((current) => current.filter((_, id) => id !== index))}>Xóa</button></div>
          </div>)}
        </div>
      </section>
      <h3>Biến thể và lô nhuộm</h3>
      {variants.map((variant, index) => (
        <fieldset className="form-grid" key={index}>
          <legend>Biến thể {index + 1}</legend>
          <label className="field">Mã SKU<input value={variant.sku} placeholder={`${code || 'SKU'}-V${index + 1}`}
            onChange={(event) => editVariant(index, { sku: event.target.value })} /></label>
          <label className="field">Màu biến thể<input value={variant.color}
            onChange={(event) => editVariant(index, { color: event.target.value })} /></label>
          <label className="field">Trọng lượng / Kích cỡ<input value={variant.weightOrSize}
            onChange={(event) => editVariant(index, { weightOrSize: event.target.value })} /></label>
          <label className="field">Lô nhuộm<input value={variant.dyeLot ?? ''}
            onChange={(event) => editVariant(index, { dyeLot: event.target.value })} /></label>
          <label className="field">Tồn kho biến thể<input type="number" min="0" value={variant.stock}
            onChange={(event) => editVariant(index, { stock: event.target.value })} /></label>
          <label className="field">Ngưỡng sắp hết biến thể<input type="number" min="0" value={variant.lowStockThreshold ?? 5}
            onChange={(event) => editVariant(index, { lowStockThreshold: Number(event.target.value) })} /></label>
          <label className="field">Giá biến thể (VND)<input type="number" min="0" value={variant.priceVnd}
            onChange={(event) => editVariant(index, { priceVnd: event.target.value })} /></label>
          <button type="button" className="mini-btn" onClick={() =>
            setVariants((current) => current.filter((_, id) => id !== index))}>Xóa biến thể</button>
        </fieldset>
      ))}
      <button type="button" className="mini-btn" onClick={() =>
        setVariants((current) => [...current, { ...defaultVariant, color: '', weightOrSize: '', stock: '0' }])}>
        Thêm biến thể
      </button>

      {initialProduct && <label className="field">Lý do chỉnh sửa giá, tồn kho hoặc thông tin sản phẩm
        <input value={changeReason} onChange={(event) => setChangeReason(event.target.value)} minLength={10} maxLength={500} required />
      </label>}
      <div style={{ marginTop: '20px', display: 'flex', gap: '10px' }}>
        <button type="submit" className="btn btn-primary">
          {initialProduct ? 'Cập nhật sản phẩm' : 'Lưu sản phẩm'}
        </button>
      </div>
    </form>
  );
}
