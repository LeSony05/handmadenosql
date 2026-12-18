import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, type FilterQuery, type Model, type PipelineStage } from 'mongoose';
import type {
  CatalogFacet,
  CatalogStats,
  CreateProductInput,
  ProductDetail,
  ProductListQuery,
  ProductSummary,
  UpdateProductInput,
} from '@handmade/shared-types';
import { Category, type CategoryDocument } from '../categories/category.schema.js';
import { REDIS_KV_STORE, type RedisKeyValueStorePort } from '../../database/redis/redis-kv.service.js';
import { Product, type ProductDocument } from './product.schema.js';

export const PRODUCTS_REPOSITORY = Symbol('PRODUCTS_REPOSITORY');

export interface ProductsRepositoryPort {
  findMany(query: ProductListQuery): Promise<{
    items: ProductSummary[];
    total: number;
    facets?: CatalogFacet[];
  }>;
  findBySlug(slug: string): Promise<ProductDetail | null>;
  create(input: CreateProductInput, actorId?: string): Promise<ProductDetail>;
  updateById(id: string, input: UpdateProductInput, actorId?: string): Promise<ProductDetail | null>;
  deleteById(id: string): Promise<boolean>;
  getStats?(): Promise<CatalogStats>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function inferProductType(categorySlug: string): 'yarn' | 'tool' | 'handmade' | 'kit' {
  if (categorySlug === 'len-soi') return 'yarn';
  if (categorySlug === 'dung-cu') return 'tool';
  if (categorySlug === 'bo-kit-diy') return 'kit';
  return 'handmade';
}

function toProductSummary(doc: Product & { _id: unknown }): ProductSummary {
  return {
    id: String(doc._id),
    code: doc.code,
    slug: doc.slug,
    name: doc.name,
    productType: doc.productType ?? inferProductType(doc.categorySlug),
    categorySlug: doc.categorySlug,
    categoryName: doc.categoryName,
    priceVnd: Math.trunc(doc.priceVnd),
    compareAtPriceVnd:
      doc.compareAtPriceVnd !== undefined && doc.compareAtPriceVnd !== null
        ? Math.trunc(doc.compareAtPriceVnd)
        : undefined,
    stock: Math.trunc(doc.stock),
    lowStockThreshold: Math.trunc(doc.lowStockThreshold ?? 5),
    status: doc.status ?? 'active',
    tag: doc.tag ?? undefined,
    imageUrl: doc.imageUrl ?? undefined,
    imageUrls: Array.isArray(doc.imageUrls) ? doc.imageUrls : [],
    visualTheme: doc.visualTheme ?? 'coral',
    ratingAverage: Number(doc.ratingAverage ?? 4.9),
    ratingCount: Math.trunc(doc.ratingCount ?? 0),
    featured: Boolean(doc.featured),
    variantOptions: Array.isArray(doc.variants) ? doc.variants.map(toProductVariant) : [],
  };
}

function toProductVariant(variant: Product['variants'][number]) {
  return {
    sku: variant.sku,
    color: variant.color,
    colorHex: variant.colorHex,
    material: variant.material,
    weightOrSize: variant.weightOrSize,
    dyeLot: variant.dyeLot,
    leadTimeOverrideDays: variant.leadTimeOverrideDays,
    priceVnd: Math.trunc(variant.priceVnd),
    stock: Math.trunc(variant.stock),
    lowStockThreshold: Math.trunc(variant.lowStockThreshold ?? 5),
  };
}

function toProductDetail(
  doc: Product & { _id: unknown },
  relatedProducts: ProductSummary[] = [],
): ProductDetail {
  return {
    ...toProductSummary(doc),
    shortDescription: doc.shortDescription ?? '',
    descriptionTitle: doc.descriptionTitle ?? '',
    descriptionParagraphs: Array.isArray(doc.descriptionParagraphs) ? doc.descriptionParagraphs : [],
    recommendedUses: Array.isArray(doc.recommendedUses) ? doc.recommendedUses : [],
    careInstructions: Array.isArray(doc.careInstructions) ? doc.careInstructions : [],
    benefits: Array.isArray(doc.benefits) ? doc.benefits : [],
    specifications: Array.isArray(doc.specifications) ? doc.specifications : [],
    attributes:
      doc.attributes && typeof doc.attributes === 'object' ? doc.attributes : undefined,
    kitResources: doc.kitResources,
    variants: Array.isArray(doc.variants) ? doc.variants.map(toProductVariant) : [],
    recentReviews: Array.isArray(doc.recentReviews) ? doc.recentReviews.slice(0, 3) : [],
    ratingBreakdown: doc.ratingBreakdown,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    relatedProducts,
  };
}

@Injectable()
export class MongooseProductsRepository implements ProductsRepositoryPort {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @Inject(REDIS_KV_STORE)
    private readonly cache: RedisKeyValueStorePort,
  ) {}

  private async validateAttributes(categorySlug: string, attributes: Record<string, unknown>) {
    const category = await this.categoryModel.findOne({ slug: categorySlug }).lean().exec();
    if (!category) throw new BadRequestException('Danh mục sản phẩm không tồn tại');
    for (const field of category.attributeTemplate ?? []) {
      const value = attributes[field.key];
      const missing = value === undefined || value === null || value === '';
      const valid = field.type === 'select'
        ? typeof value === 'string' && field.options?.includes(value)
        : typeof value === field.type && (field.type !== 'number' || Number.isFinite(value));
      if (missing ? field.required : !valid) {
        throw new BadRequestException(`Thuộc tính "${field.label}" thiếu hoặc sai định dạng`);
      }
    }
    return category;
  }

  async findMany(query: ProductListQuery) {
    const filter: FilterQuery<ProductDocument> = {};
    const category = query.category && query.facets
      ? await this.categoryModel.findOne({ slug: query.category }).lean().exec()
      : null;

    if (query.status) {
      filter.status = query.status;
    }
    if (query.category) {
      const descendants = category
        ? await this.categoryModel.distinct('slug', { 'ancestors.id': String(category._id) }).exec()
        : [];
      filter.categorySlug = { $in: [query.category, ...descendants] };
    }
    if (query.productType) {
      filter.productType = query.productType;
    }
    if (query.dyeLot && !query.facets) {
      filter['variants.dyeLot'] = query.dyeLot;
    }
    if (query.minPriceVnd !== undefined || query.maxPriceVnd !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (query.minPriceVnd !== undefined) priceFilter.$gte = query.minPriceVnd;
      if (query.maxPriceVnd !== undefined) priceFilter.$lte = query.maxPriceVnd;
      filter.priceVnd = priceFilter;
    }
    if (query.featured !== undefined) {
      filter.featured = query.featured;
    }
    if (query.search) {
      if (query.facets) {
        filter.$text = { $search: query.search };
      } else {
        const regex = new RegExp(escapeRegExp(query.search), 'i');
        filter.$or = [{ name: regex }, { code: regex }, { shortDescription: regex }];
      }
    }

    const sortSpec: Record<string, 1 | -1> =
      query.sort === 'price-asc'
        ? { priceVnd: 1, _id: 1 }
        : query.sort === 'price-desc'
          ? { priceVnd: -1, _id: 1 }
          : query.sort === 'newest'
            ? { createdAt: -1, _id: 1 }
            : { ratingCount: -1, featured: -1, _id: 1 };

    const skip = (query.page - 1) * query.limit;

    if (query.facets) {
      const selected = new Map<string, string>();
      for (const value of query.attribute ?? []) {
        const delimiter = value.indexOf(':');
        selected.set(value.slice(0, delimiter), value.slice(delimiter + 1));
      }
      const fields = (category?.attributeTemplate ?? [])
        .filter(({ key }) => /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key))
        .slice(0, 12)
        .map(({ key, label }) => ({
          key,
          label,
          expression: { $convert: { input: `$attributes.${key}`, to: 'string', onError: null, onNull: null } },
          value: selected.get(key),
        }));
      const lot = {
        key: 'dyeLot',
        label: 'Lô nhuộm',
        expression: '$variants.dyeLot',
        value: query.dyeLot,
      };
      const dimensions = [...fields.filter(({ key }) => key !== lot.key), lot];
      const selectionStages = (excludedKey?: string): PipelineStage.FacetPipelineStage[] =>
        dimensions.filter(({ value, key }) => value !== undefined && key !== excludedKey)
          .map(({ key, value, expression }) => key === lot.key
            ? { $match: { 'variants.dyeLot': value } }
            : { $match: { $expr: { $eq: [expression, { $literal: value }] } } });
      const facets: PipelineStage.Facet['$facet'] = {
        items: [...selectionStages(), { $sort: sortSpec }, { $skip: skip }, { $limit: query.limit }],
        total: [...selectionStages(), { $count: 'count' }],
      };
      dimensions.forEach(({ key, expression }, index) => {
        facets[`options${index}`] = [
          ...selectionStages(key),
          { $project: { value: expression } },
          { $unwind: '$value' },
          { $match: { value: { $type: 'string', $ne: '' } } },
          { $group: { _id: { product: '$_id', value: '$value' } } },
          { $group: { _id: '$_id.value', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $limit: 40 },
          { $project: { _id: 0, value: '$_id', count: 1 } },
        ];
      });
      const [result] = await this.productModel.aggregate<{
        items: Array<Product & { _id: unknown }>;
        total: Array<{ count: number }>;
        [facet: `options${number}`]: CatalogFacet['options'];
      }>([{ $match: filter }, { $facet: facets }]).exec();

      return {
        items: result?.items.map(toProductSummary) ?? [],
        total: result?.total[0]?.count ?? 0,
        facets: dimensions.map(({ key, label }, index) => ({
          key,
          label,
          options: result?.[`options${index}`] ?? [],
        })),
      };
    }

    const [docs, total] = await Promise.all([
      this.productModel.find(filter).sort(sortSpec).skip(skip).limit(query.limit).lean().exec(),
      this.productModel.countDocuments(filter).exec(),
    ]);

    return {
      items: docs.map((doc) => toProductSummary(doc as Product & { _id: unknown })),
      total,
    };
  }

  async findBySlug(slug: string): Promise<ProductDetail | null> {
    const doc = await this.productModel.findOne({ slug }).lean().exec();
    if (!doc) {
      return null;
    }

    const sameCategoryDocs = await this.productModel
      .find({
        slug: { $ne: slug },
        status: 'active',
        categorySlug: doc.categorySlug,
      })
      .sort({ ratingCount: -1 })
      .limit(4)
      .lean()
      .exec();

    let relatedDocs = [...sameCategoryDocs];
    if (relatedDocs.length < 4) {
      const excludedSlugs = [slug, ...relatedDocs.map((item) => item.slug)];
      const extraDocs = await this.productModel
        .find({
          slug: { $nin: excludedSlugs },
          status: 'active',
        })
        .sort({ ratingCount: -1 })
        .limit(4 - relatedDocs.length)
        .lean()
        .exec();
      relatedDocs = [...relatedDocs, ...extraDocs];
    }

    const relatedSummaries = relatedDocs.map((item) =>
      toProductSummary(item as Product & { _id: unknown }),
    );

    return toProductDetail(doc as Product & { _id: unknown }, relatedSummaries);
  }

  async create(input: CreateProductInput, actorId = 'system'): Promise<ProductDetail> {
    const category = await this.validateAttributes(input.categorySlug, input.attributes ?? {});
    const session = await this.productModel.db.startSession();
    try {
      return await session.withTransaction(async () => {
        const [created] = await this.productModel.create([{ ...input, categoryName: category.name }], { session });
        if (!created) throw new ConflictException('Không thể tạo sản phẩm');
        const opening = input.variants.length ? input.variants.map((variant) => ({
          sku: variant.sku, dyeLot: variant.dyeLot, quantity: variant.stock,
        })) : [{ sku: `${input.code}-STD`, dyeLot: undefined, quantity: input.stock }];
        const movements = opening.filter((row) => row.quantity > 0).map((row) => ({
          movementId: randomUUID(), productSlug: input.slug, variantSku: row.sku, dyeLot: row.dyeLot,
          quantityDelta: row.quantity, type: 'ADJUSTMENT', actor: actorId,
          reason: 'Tồn đầu kỳ khi tạo sản phẩm', createdAt: new Date(),
        }));
        if (movements.length) await this.productModel.db.collection('stock_movements').insertMany(movements, { session });
        await this.productModel.db.collection('business_audit').insertOne({ action: 'PRODUCT_CREATED', actorId,
          targetType: 'product', targetId: String(created._id), before: null,
          after: { priceVnd: input.priceVnd, stock: input.stock },
          reason: 'Tạo sản phẩm và tồn đầu kỳ', at: new Date() }, { session });
        return toProductDetail(created.toObject() as Product & { _id: unknown }, []);
      });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new ConflictException('Mã sản phẩm hoặc slug đã tồn tại');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }

  async updateById(id: string, input: UpdateProductInput, actorId = 'system'): Promise<ProductDetail | null> {
    const filter: FilterQuery<ProductDocument> = isValidObjectId(id)
      ? { $or: [{ _id: id }, { slug: id }, { code: id }] }
      : { $or: [{ slug: id }, { code: id }] };
    const existing = await this.productModel.findOne(filter).lean().exec();
    if (!existing) return null;
    const { expectedUpdatedAt, changeReason, ...changes } = input;
    if (!changeReason && (changes.priceVnd !== undefined || changes.stock !== undefined || changes.variants !== undefined)) {
      throw new BadRequestException('Thay đổi giá hoặc tồn kho cần lý do tối thiểu 10 ký tự');
    }
    if (changes.categorySlug !== undefined || changes.attributes !== undefined || changes.categoryName !== undefined) {
      const category = await this.validateAttributes(
        changes.categorySlug ?? existing.categorySlug,
        changes.attributes ?? existing.attributes ?? {},
      );
      changes.categoryName = category.name;
    }

    const session = await this.productModel.db.startSession();
    let updated: Product & { _id: unknown };
    try {
      updated = await session.withTransaction(async () => {
        const current = await this.productModel.findOne({ _id: existing._id }).session(session).lean().exec();
        if (!current) throw new ConflictException('Sản phẩm đã bị xóa');
        if (expectedUpdatedAt && new Date(expectedUpdatedAt).getTime() !== new Date(current.updatedAt!).getTime()) {
          throw new ConflictException('Sản phẩm hoặc tồn kho đã thay đổi. Mở lại chi tiết trước khi lưu.');
        }
        if (changes.variants !== undefined) {
          const costBySku = new Map((current.variants as Array<typeof current.variants[number] & { averageCostVnd?: number }> ?? [])
            .map((variant) => [variant.sku, variant.averageCostVnd]));
          changes.variants = changes.variants.map((variant) => ({ ...variant,
            ...(costBySku.get(variant.sku) !== undefined ? { averageCostVnd: costBySku.get(variant.sku) } : {}) }));
        }
        const next = await this.productModel.findOneAndUpdate({ _id: current._id, updatedAt: current.updatedAt },
          { $set: changes }, { new: true, session }).lean().exec();
        if (!next) throw new ConflictException('Sản phẩm hoặc tồn kho đã thay đổi. Mở lại chi tiết trước khi lưu.');
        const movements: Array<Record<string, unknown>> = [];
        const priorVariants = new Map((current.variants ?? []).map((variant) => [variant.sku, variant]));
        const nextVariants = new Map((next.variants ?? []).map((variant) => [variant.sku, variant]));
        for (const sku of new Set([...priorVariants.keys(), ...nextVariants.keys()])) {
          const prior = priorVariants.get(sku);
          const after = nextVariants.get(sku);
          const delta = (after?.stock ?? 0) - (prior?.stock ?? 0);
          if (changes.variants !== undefined && prior && !after && prior.stock > 0) {
            throw new ConflictException('Không thể xóa SKU còn tồn kho');
          }
          if (delta) movements.push({ movementId: randomUUID(), productSlug: next.slug, variantSku: sku,
            dyeLot: after?.dyeLot ?? prior?.dyeLot, quantityDelta: delta, type: 'ADJUSTMENT', actor: actorId,
            reason: changeReason ?? 'Điều chỉnh dữ liệu sản phẩm', createdAt: new Date() });
        }
        const variantDelta = movements.reduce((sum, item) => sum + Number(item.quantityDelta), 0);
        const totalDelta = next.stock - current.stock;
        if (totalDelta !== variantDelta) movements.push({ movementId: randomUUID(), productSlug: next.slug,
          variantSku: `${next.code}-STD`, quantityDelta: totalDelta - variantDelta, type: 'ADJUSTMENT', actor: actorId,
          reason: changeReason ?? 'Điều chỉnh dữ liệu sản phẩm', createdAt: new Date() });
        if (movements.length) await this.productModel.db.collection('stock_movements').insertMany(movements, { session });
        await this.productModel.db.collection('business_audit').insertOne({ action: 'PRODUCT_UPDATED', actorId,
          targetType: 'product', targetId: String(next._id), reason: changeReason ?? 'Cập nhật sản phẩm',
          before: { priceVnd: current.priceVnd, stock: current.stock,
            variants: (current.variants ?? []).map(({ sku, priceVnd, stock }) => ({ sku, priceVnd, stock })) },
          after: { priceVnd: next.priceVnd, stock: next.stock,
            variants: (next.variants ?? []).map(({ sku, priceVnd, stock }) => ({ sku, priceVnd, stock })) }, at: new Date(),
        }, { session });
        return next as Product & { _id: unknown };
      });
    } finally {
      await session.endSession();
    }
    if (existing.slug !== updated.slug) await this.cache.del(`cache:product:${existing.slug}`).catch(() => undefined);
    return toProductDetail(updated as Product & { _id: unknown }, []);
  }

  async deleteById(id: string): Promise<boolean> {
    const filter: FilterQuery<ProductDocument> = isValidObjectId(id)
      ? { $or: [{ _id: id }, { slug: id }, { code: id }] }
      : { $or: [{ slug: id }, { code: id }] };

    const deleted = await this.productModel.findOneAndUpdate(filter, { $set: { status: 'archived' } }, { new: true }).lean().exec();
    if (deleted) await this.cache.del(`cache:product:${deleted.slug}`).catch(() => undefined);
    return Boolean(deleted);
  }

  async getStats(): Promise<CatalogStats> {
    const rows = await this.productModel
      .aggregate<{
        _id: string;
        categoryName: string;
        productCount: number;
        totalStock: number;
        minPriceVnd: number;
        maxPriceVnd: number;
        avgPriceVnd: number;
        inventoryValueVnd: number;
      }>([
        { $match: { status: 'active' } },
        {
          $group: {
            _id: '$categorySlug',
            categoryName: { $first: '$categoryName' },
            productCount: { $sum: 1 },
            totalStock: { $sum: '$stock' },
            minPriceVnd: { $min: '$priceVnd' },
            maxPriceVnd: { $max: '$priceVnd' },
            avgPriceVnd: { $avg: '$priceVnd' },
            inventoryValueVnd: { $sum: { $multiply: ['$priceVnd', '$stock'] } },
          },
        },
        { $sort: { productCount: -1, _id: 1 } },
      ])
      .exec();

    const byCategory = rows.map((row) => ({
      categorySlug: String(row._id),
      categoryName: String(row.categoryName ?? row._id),
      productCount: Math.trunc(row.productCount),
      totalStock: Math.trunc(row.totalStock),
      minPriceVnd: Math.trunc(row.minPriceVnd),
      maxPriceVnd: Math.trunc(row.maxPriceVnd),
      avgPriceVnd: Math.round(row.avgPriceVnd),
      inventoryValueVnd: Math.trunc(row.inventoryValueVnd),
    }));

    const totalProducts = byCategory.reduce((sum, item) => sum + item.productCount, 0);
    const totalStock = byCategory.reduce((sum, item) => sum + item.totalStock, 0);
    const totalInventoryValueVnd = byCategory.reduce(
      (sum, item) => sum + item.inventoryValueVnd,
      0,
    );
    const weightedPriceSum = byCategory.reduce(
      (sum, item) => sum + item.avgPriceVnd * item.productCount,
      0,
    );

    return {
      totalProducts,
      totalStock,
      averagePriceVnd: totalProducts > 0 ? Math.round(weightedPriceSum / totalProducts) : 0,
      totalInventoryValueVnd,
      byCategory,
    };
  }
}
