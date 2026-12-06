'use client';

import React, { useEffect, useState } from 'react';
import {
  CreateProductInputSchema,
  type CategorySummary,
  type CreateProductInput,
  type ProductDetail,
  type ProductType,
  type ProductVariant,
  type ProductSummary,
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
  onSubmit: (payload: CreateProductInput) => void | Promise<void>;
  onCancel?: () => void;
}

type VariantFields = Omit<ProductVariant, 'stock' | 'priceVnd'> & { stock: string; priceVnd: string };
const defaultVariant: VariantFields = {
  sku: '', color: 'Cam san hô', weightOrSize: '125g', stock: '24', priceVnd: '',
};

export function ProductForm({ initialProduct, categories, onSubmit, onCancel }: ProductFormProps) {
  const [code, setCode] = useState(initialProduct?.code ?? '');
  const [slug, setSlug] = useState(initialProduct?.slug ?? '');
  const [name, setName] = useState(initialProduct?.name ?? '');
  const [categorySlug, setCategorySlug] = useState(initialProduct?.categorySlug ?? 'len-soi');
  const [priceVndInput, setPriceVndInput] = useState(
    initialProduct ? String(initialProduct.priceVnd) : '',
  );
  const [stockInput, setStockInput] = useState(initialProduct ? String(initialProduct.stock) : '');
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

  useEffect(() => {
    setCode(initialProduct?.code ?? '');
    setSlug(initialProduct?.slug ?? '');
    setName(initialProduct?.name ?? '');
    setCategorySlug(initialProduct?.categorySlug ?? 'len-soi');
    setPriceVndInput(initialProduct ? String(initialProduct.priceVnd) : '');
    setStockInput(initialProduct ? String(initialProduct.stock) : '');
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
      status: initialProduct?.status ?? 'active',
      visualTheme,
      featured: initialProduct?.featured ?? false,
      ratingAverage: initialProduct?.ratingAverage ?? 4.9,
      ratingCount: initialProduct?.ratingCount ?? 0,
      imageUrl: initialProduct?.imageUrl,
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

    await onSubmit(parsed.data);
  }

  function editVariant(index: number, changes: Partial<VariantFields>) {
    setVariants((current) => current.map((variant, id) => id === index ? { ...variant, ...changes } : variant));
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

      <div style={{ marginTop: '20px', display: 'flex', gap: '10px' }}>
        <button type="submit" className="btn btn-primary">
          {initialProduct ? 'Cập nhật sản phẩm' : 'Lưu sản phẩm'}
        </button>
      </div>
    </form>
  );
}
