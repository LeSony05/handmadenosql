import { BadRequestException, ConflictException, Controller, Get, Headers, Inject, Injectable,
  Module, OnModuleInit, Post, Body, ServiceUnavailableException, Param, Patch } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Types, type Connection } from 'mongoose';
import { z } from 'zod';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { RedisModule } from '../../database/redis/redis.module.js';
import { REDIS_KV_STORE, type RedisKeyValueStorePort } from '../../database/redis/redis-kv.service.js';

const SupplierInput = z.strictObject({
  name: z.string().trim().min(2).max(150),
  contactEmail: z.email().optional(),
  phone: z.string().trim().max(30).optional(),
});
const ReceiptInput = z.strictObject({
  reference: z.string().trim().min(5).max(100),
  supplierId: z.string().regex(/^[a-f0-9]{24}$/i),
  reason: z.string().trim().min(10).max(500),
  lines: z.array(z.strictObject({
    productSlug: z.string().trim().min(1),
    variantSku: z.string().trim().min(1).optional(),
    quantity: z.number().int().positive().max(100_000),
    unitCostVnd: z.number().int().nonnegative().max(1_000_000_000),
  })).min(1).max(50),
});
const BaselineInput = z.strictObject({
  productSlug: z.string().trim().min(1),
  variantSku: z.string().trim().min(1).optional(),
  unitCostVnd: z.number().int().nonnegative().max(1_000_000_000),
  reason: z.string().trim().min(10).max(500),
});
const CountInput = z.strictObject({
  productSlug: z.string().trim().min(1), variantSku: z.string().trim().min(1).optional(),
  countedAvailable: z.number().int().nonnegative().max(1_000_000),
  reason: z.string().trim().min(10).max(500),
});

function weightedAverage(oldQuantity: number, oldUnitCost: number, receivedQuantity: number,
  receivedUnitCost: number): number {
  const quantity = BigInt(oldQuantity + receivedQuantity);
  const value = BigInt(oldQuantity) * BigInt(oldUnitCost) + BigInt(receivedQuantity) * BigInt(receivedUnitCost);
  return Number((value + quantity / 2n) / quantity);
}

@Injectable()
class InventoryService implements OnModuleInit {
  constructor(@InjectConnection() private readonly connection: Connection,
    @Inject(REDIS_KV_STORE) private readonly cache: RedisKeyValueStorePort) {}

  async onModuleInit() {
    const db = this.connection.db;
    if (!db) throw new ServiceUnavailableException('MongoDB chưa sẵn sàng');
    await Promise.all([
      db.collection('purchase_receipts').createIndex({ reference: 1 }, { unique: true }),
      db.collection('purchase_receipts').createIndex({ supplierId: 1, createdAt: -1 }),
      db.collection('suppliers').createIndex({ name: 1 }),
      db.collection('inventory_counts').createIndex({ status: 1, createdAt: -1 }),
    ]);
  }

  async listSuppliers() {
    return { items: await this.connection.db!.collection('suppliers').find({},
      { projection: { name: 1, contactEmail: 1, phone: 1, createdAt: 1 } })
      .sort({ name: 1 }).limit(100).toArray() };
  }

  async createSupplier(raw: unknown, actorId: string) {
    const parsed = SupplierInput.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Thông tin nhà cung cấp không hợp lệ');
    const now = new Date();
    const created = await this.connection.db!.collection('suppliers').insertOne({ ...parsed.data,
      status: 'active', createdAt: now, createdBy: actorId });
    return { id: String(created.insertedId), ...parsed.data };
  }

  async listReceipts() {
    return { items: await this.connection.db!.collection('purchase_receipts').find({})
      .sort({ createdAt: -1 }).limit(100).toArray() };
  }

  async listCounts() {
    return { items: await this.connection.db!.collection('inventory_counts').find({})
      .sort({ createdAt: -1 }).limit(100).toArray() };
  }

  async proposeCount(raw: unknown, actorId: string) {
    const parsed = CountInput.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Biên bản kiểm kê không hợp lệ');
    const input = parsed.data;
    const db = this.connection.db!;
    const product = await db.collection('san_pham').findOne({ slug: input.productSlug });
    if (!product) throw new ConflictException('Sản phẩm không tồn tại');
    const variants = Array.isArray(product.variants) ? product.variants as Array<Record<string, unknown>> : [];
    const variant = input.variantSku ? variants.find((item) => item.sku === input.variantSku) : undefined;
    if (input.variantSku && !variant || !input.variantSku && variants.length) {
      throw new ConflictException('Cần chọn đúng SKU để kiểm kê');
    }
    const expectedAvailable = Number(variant ? variant.stock : product.stock);
    if (!Number.isInteger(expectedAvailable) || expectedAvailable < 0) throw new ConflictException('Tồn kho không hợp lệ');
    const document = { ...input, expectedAvailable, status: 'PENDING', actorId, createdAt: new Date() };
    const result = await db.collection('inventory_counts').insertOne(document);
    return { id: String(result.insertedId), ...document };
  }

  async decideCount(id: string, approve: boolean, actorId: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Mã kiểm kê không hợp lệ');
    const db = this.connection.db!;
    if (!(await db.admin().command({ hello: 1 })).setName) {
      throw new ServiceUnavailableException('Duyệt kiểm kê yêu cầu MongoDB replica set');
    }
    const session = await this.connection.startSession();
    try {
      const result = await session.withTransaction(async () => {
        const counts = db.collection('inventory_counts');
        const count = await counts.findOne({ _id: new Types.ObjectId(id), status: 'PENDING' }, { session });
        if (!count) throw new ConflictException('Biên bản đã được xử lý');
        const product = await db.collection('san_pham').findOne({ slug: count.productSlug }, { session });
        if (!product) throw new ConflictException('Sản phẩm không tồn tại');
        const variants = Array.isArray(product.variants) ? product.variants as Array<Record<string, unknown>> : [];
        const index = count.variantSku ? variants.findIndex((variant) => variant.sku === count.variantSku) : -1;
        if (count.variantSku && index < 0 || !count.variantSku && variants.length) throw new ConflictException('SKU đã thay đổi');
        const current = Number(index < 0 ? product.stock : variants[index]?.stock);
        if (current !== count.expectedAvailable) throw new ConflictException('Tồn kho đã thay đổi; cần kiểm kê lại');
        const delta = count.countedAvailable - current;
        if (approve && delta !== 0) {
          const increments: Record<string, number> = { stock: delta };
          if (index >= 0) increments[`variants.${index}.stock`] = delta;
          const updated = await db.collection('san_pham').updateOne({ _id: product._id, stock: product.stock,
            ...(index >= 0 ? { [`variants.${index}.stock`]: current } : {}) },
          { $inc: increments, $set: { updatedAt: new Date() } }, { session });
          if (updated.modifiedCount !== 1) throw new ConflictException('Tồn kho vừa thay đổi; cần kiểm kê lại');
          await db.collection('stock_movements').insertOne({ movementId: `count:${id}`,
            productSlug: count.productSlug, variantSku: count.variantSku ?? `${product.code}-STD`,
            dyeLot: index < 0 ? undefined : variants[index]?.dyeLot, quantityDelta: delta,
            type: 'ADJUSTMENT', actor: actorId, reason: count.reason, createdAt: new Date() }, { session });
        }
        const status = approve ? 'APPROVED' : 'REJECTED';
        const changed = await counts.updateOne({ _id: count._id, status: 'PENDING' },
          { $set: { status, decidedBy: actorId, decidedAt: new Date() } }, { session });
        if (changed.modifiedCount !== 1) throw new ConflictException('Biên bản đã được xử lý');
        await db.collection('business_audit').insertOne({ action: `INVENTORY_COUNT_${status}`,
          actorId, targetType: 'inventory_count', targetId: id,
          before: { available: current }, after: { available: approve ? count.countedAvailable : current },
          reason: count.reason, at: new Date() }, { session });
        return { id, status, productSlug: count.productSlug, variantSku: count.variantSku,
          expectedAvailable: current, countedAvailable: count.countedAvailable };
      });
      if (approve) await this.cache.del(`cache:product:${result.productSlug}`).catch(() => undefined);
      return result;
    } finally { await session.endSession(); }
  }

  async setOpeningCost(raw: unknown, actorId: string) {
    const parsed = BaselineInput.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Giá vốn đầu kỳ không hợp lệ');
    const input = parsed.data;
    const db = this.connection.db!;
    const session = await this.connection.startSession();
    try {
      return await session.withTransaction(async () => {
        const product = await db.collection('san_pham').findOne({ slug: input.productSlug }, { session });
        if (!product) throw new ConflictException('Sản phẩm không tồn tại');
        const variants = Array.isArray(product.variants) ? product.variants as Array<Record<string, unknown>> : [];
        const index = input.variantSku ? variants.findIndex((variant) => variant.sku === input.variantSku) : -1;
        if (input.variantSku && index < 0) throw new ConflictException('SKU không tồn tại');
        if (!input.variantSku && variants.length) throw new ConflictException('Cần chọn SKU của sản phẩm có biến thể');
        const field = index < 0 ? 'averageCostVnd' : `variants.${index}.averageCostVnd`;
        const before = index < 0 ? product.averageCostVnd : variants[index]?.averageCostVnd;
        if (before !== undefined && before !== null) throw new ConflictException('Giá vốn đầu kỳ đã có; dùng phiếu nhập để cập nhật');
        const result = await db.collection('san_pham').updateOne({ _id: product._id, [field]: { $exists: false } },
          { $set: { [field]: input.unitCostVnd, updatedAt: new Date() } }, { session });
        if (result.modifiedCount !== 1) throw new ConflictException('Giá vốn đã được cập nhật');
        await db.collection('business_audit').insertOne({ action: 'OPENING_COST_SET', actorId,
          targetType: 'product', targetId: input.productSlug, before: { unitCostVnd: null },
          after: { unitCostVnd: input.unitCostVnd, variantSku: input.variantSku ?? null },
          reason: input.reason, at: new Date() }, { session });
        return { productSlug: input.productSlug, variantSku: input.variantSku,
          averageCostVnd: input.unitCostVnd };
      });
    } finally { await session.endSession(); }
  }

  async receive(raw: unknown, actorId: string) {
    const parsed = ReceiptInput.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Phiếu nhập không hợp lệ');
    const input = parsed.data;
    const keys = input.lines.map((line) => `${line.productSlug}:${line.variantSku ?? ''}`);
    if (new Set(keys).size !== keys.length) throw new BadRequestException('Một SKU chỉ được ghi một dòng trong phiếu');
    const db = this.connection.db!;
    const receipts = db.collection('purchase_receipts');
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const previous = await receipts.findOne({ reference: input.reference });
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new ConflictException('Mã phiếu đã dùng cho nội dung khác');
      return previous;
    }
    const hello = await db.admin().command({ hello: 1 });
    if (!hello.setName) throw new ServiceUnavailableException('Nhập kho yêu cầu MongoDB replica set');
    const session = await this.connection.startSession();
    try {
      const receipt = await session.withTransaction(async () => {
        const supplier = await db.collection('suppliers').findOne({ _id: new Types.ObjectId(input.supplierId), status: 'active' }, { session });
        if (!supplier) throw new ConflictException('Nhà cung cấp không tồn tại');
        const lines = [];
        for (const [lineIndex, line] of input.lines.entries()) {
          const product = await db.collection('san_pham').findOne({ slug: line.productSlug }, { session });
          if (!product) throw new ConflictException(`Sản phẩm ${line.productSlug} không tồn tại`);
          const variants = Array.isArray(product.variants) ? product.variants as Array<Record<string, unknown>> : [];
          const index = line.variantSku ? variants.findIndex((variant) => variant.sku === line.variantSku) : -1;
          if (line.variantSku && index < 0 || !line.variantSku && variants.length) throw new ConflictException('SKU không hợp lệ');
          const oldQuantity = Number(index < 0 ? product.stock : variants[index]?.stock);
          const oldCost = index < 0 ? product.averageCostVnd : variants[index]?.averageCostVnd;
          if (!Number.isInteger(oldQuantity) || oldQuantity < 0) throw new ConflictException('Tồn kho hiện tại không hợp lệ');
          if (oldQuantity > 0 && (!Number.isInteger(oldCost) || Number(oldCost) < 0)) {
            throw new ConflictException('Cần khai báo giá vốn đầu kỳ của SKU trước khi nhập hàng');
          }
          const averageCostVnd = weightedAverage(oldQuantity, Number(oldCost ?? 0), line.quantity, line.unitCostVnd);
          const changes: Record<string, number | Date> = { updatedAt: new Date() };
          const increments: Record<string, number> = { stock: line.quantity };
          if (index < 0) changes.averageCostVnd = averageCostVnd;
          else { changes[`variants.${index}.averageCostVnd`] = averageCostVnd;
            increments[`variants.${index}.stock`] = line.quantity; }
          const updated = await db.collection('san_pham').updateOne({ _id: product._id, stock: product.stock,
            ...(index < 0 ? { 'variants.0': { $exists: false } } : { [`variants.${index}.stock`]: oldQuantity }) },
            { $inc: increments, $set: changes }, { session });
          if (updated.modifiedCount !== 1) throw new ConflictException('Tồn kho vừa thay đổi; thử lại phiếu nhập');
          await db.collection('stock_movements').insertOne({ movementId: `${input.reference}:${lineIndex}`,
            productSlug: line.productSlug, variantSku: line.variantSku ?? `${product.code}-STD`,
            dyeLot: index < 0 ? undefined : variants[index]?.dyeLot,
            quantityDelta: line.quantity, type: 'PURCHASE_RECEIPT', actor: actorId,
            reason: input.reason, createdAt: new Date() }, { session });
          lines.push({ ...line, previousQuantity: oldQuantity, previousAverageCostVnd: oldCost ?? null,
            averageCostVnd });
        }
        const document = { reference: input.reference, fingerprint, supplierId: input.supplierId,
          supplierName: supplier.name, lines, reason: input.reason, actorId, createdAt: new Date(),
          totalCostVnd: lines.reduce((sum, line) => sum + line.quantity * line.unitCostVnd, 0) };
        await receipts.insertOne(document, { session });
        await db.collection('business_audit').insertOne({ action: 'PURCHASE_RECEIPT', actorId,
          targetType: 'purchase_receipt', targetId: input.reference, before: null,
          after: { supplierId: input.supplierId, lines }, reason: input.reason, at: new Date() }, { session });
        return document;
      });
      for (const line of input.lines) await this.cache.del(`cache:product:${line.productSlug}`).catch(() => undefined);
      return receipt;
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        const existing = await receipts.findOne({ reference: input.reference });
        if (existing?.fingerprint === fingerprint) return existing;
        throw new ConflictException('Mã phiếu nhập đã tồn tại');
      }
      throw error;
    } finally { await session.endSession(); }
  }
}

@Controller('inventory')
class InventoryController {
  constructor(@Inject(InventoryService) private readonly inventory: InventoryService,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Get('suppliers') async suppliers(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.inventory.listSuppliers();
  }
  @Post('suppliers') async createSupplier(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.inventory.createSupplier(body, actor.sub);
  }
  @Get('receipts') async receipts(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.inventory.listReceipts();
  }
  @Post('receipts') async receive(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.inventory.receive(body, actor.sub);
  }
  @Post('opening-costs') async openingCost(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.inventory.setOpeningCost(body, actor.sub);
  }
  @Get('counts') async counts(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.inventory.listCounts();
  }
  @Post('counts') async proposeCount(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.inventory.proposeCount(body, actor.sub);
  }
  @Patch('counts/:id/decision') async decideCount(@Param('id') id: string, @Body() body: unknown,
    @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    const parsed = z.strictObject({ approve: z.boolean() }).safeParse(body);
    if (!parsed.success) throw new BadRequestException('Quyết định kiểm kê không hợp lệ');
    return this.inventory.decideCount(id, parsed.data.approve, actor.sub);
  }
}

@Module({ imports: [AuthModule, RedisModule], controllers: [InventoryController], providers: [InventoryService] })
export class InventoryModule {}
