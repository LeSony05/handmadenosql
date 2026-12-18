import { BadRequestException, Controller, Get, Headers, Inject, Injectable, Module, Query } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';

type StoredCost = { unitCostVnd?: number | null; totalCostVnd?: number | null };
type StoredOrder = { orderCode: string; createdAt: Date; status: string; paymentMethod: string;
  paymentStatus?: string; paymentException?: string; codStatus?: string; subtotalVnd: number; discountVnd?: number;
  shippingFeeVnd: number; totalVnd: number; refundedVnd?: number; codCollectedVnd?: number;
  codRemittedVnd?: number; costSnapshots?: StoredCost[]; items?: unknown[] };

@Injectable()
class ReportsService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async finance(query: Record<string, unknown>) {
    const from = typeof query.from === 'string' ? query.from : '';
    const to = typeof query.to === 'string' ? query.to : '';
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(from) || !/^20\d{2}-\d{2}-\d{2}$/.test(to)) {
      throw new BadRequestException('Cần khoảng ngày from và to theo YYYY-MM-DD');
    }
    const start = new Date(`${from}T00:00:00+07:00`);
    const end = new Date(`${to}T23:59:59.999+07:00`);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start ||
      end.getTime() - start.getTime() > 366 * 2 * 86400_000) {
      throw new BadRequestException('Khoảng ngày không hợp lệ hoặc quá hai năm');
    }
    const paymentMethod = query.paymentMethod;
    if (paymentMethod !== undefined && !['COD', 'VNPAY_QR'].includes(String(paymentMethod))) {
      throw new BadRequestException('Phương thức thanh toán không hợp lệ');
    }
    const status = query.status;
    const statuses = ['PENDING', 'CONFIRMED', 'CRAFTING', 'PACKAGING', 'SHIPPING', 'DELIVERED',
      'DELIVERY_FAILED', 'RETURNED', 'COMPLETED', 'CANCELLED'];
    if (status !== undefined && !statuses.includes(String(status))) throw new BadRequestException('Trạng thái không hợp lệ');
    const filter = { createdAt: { $gte: start, $lte: end },
      ...(paymentMethod ? { paymentMethod } : {}), ...(status ? { status } : {}) };
    const docs = await this.connection.db!.collection<StoredOrder>('don_hang')
      .find(filter).sort({ createdAt: -1 }).limit(10_001).toArray();
    if (docs.length > 10_000) throw new BadRequestException('Khoảng ngày có quá nhiều đơn; hãy thu hẹp bộ lọc');
    let orderValueVnd = 0;
    let verifiedCollectedVnd = 0;
    let refundedVnd = 0;
    let recognizedRefundsVnd = 0;
    let codCollectedVnd = 0;
    let codRemittedVnd = 0;
    let recognizedGoodsVnd = 0;
    let recognizedShippingVnd = 0;
    let knownCostVnd = 0;
    let missingCostOrders = 0;
    let paymentExceptions = 0;
    for (const order of docs) {
      orderValueVnd += order.totalVnd;
      refundedVnd += order.refundedVnd ?? 0;
      codCollectedVnd += order.codCollectedVnd ?? 0;
      codRemittedVnd += order.codRemittedVnd ?? 0;
      if (order.paymentMethod === 'VNPAY_QR' && order.paymentStatus === 'PAID') {
        verifiedCollectedVnd += order.totalVnd;
      } else if (order.paymentMethod === 'COD') verifiedCollectedVnd += order.codCollectedVnd ?? 0;
      if (order.paymentException) paymentExceptions++;
      if (order.status !== 'COMPLETED' || order.paymentMethod === 'VNPAY_QR' && order.paymentStatus !== 'PAID' ||
        order.paymentMethod === 'COD' && order.codStatus !== 'REMITTED_TO_SHOP') continue;
      recognizedGoodsVnd += order.subtotalVnd - (order.discountVnd ?? 0);
      recognizedShippingVnd += order.shippingFeeVnd;
      recognizedRefundsVnd += order.refundedVnd ?? 0;
      if (!order.costSnapshots || order.costSnapshots.length !== (order.items?.length ?? 0) ||
        order.costSnapshots.some((line) => line.totalCostVnd === null || line.totalCostVnd === undefined)) {
        missingCostOrders++;
      } else knownCostVnd += order.costSnapshots.reduce((sum, line) => sum + Number(line.totalCostVnd), 0);
    }
    const unallocatedRefundVnd = refundedVnd;
    const netSalesAfterRefundVnd = recognizedGoodsVnd + recognizedShippingVnd - recognizedRefundsVnd;
    return { period: { from, to, timezone: 'Asia/Ho_Chi_Minh' }, filters: { paymentMethod: paymentMethod ?? null,
      status: status ?? null }, orderCount: docs.length, orderValueVnd, verifiedCollectedVnd,
      refundedVnd, recognizedRefundsVnd, unallocatedRefundVnd, codCollectedVnd, codRemittedVnd,
      codAwaitingRemittanceVnd: Math.max(0, codCollectedVnd - codRemittedVnd),
      recognizedGoodsVnd, recognizedShippingVnd, netSalesAfterRefundVnd,
      costOfGoodsVnd: missingCostOrders ? null : knownCostVnd,
      contributionBeforeExpensesVnd: missingCostOrders ? null : netSalesAfterRefundVnd - knownCostVnd,
      operatingProfitVnd: null, missingCostOrders, paymentExceptions,
      notes: ['Tiền hoàn chưa phân bổ riêng cho hàng và phí giao.',
        'Chưa có dữ liệu chi phí nhân công, phí giao thực trả, phí cổng và chi phí khác để tính lợi nhuận quản trị.'],
    };
  }
}

@Controller('reports')
class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Get('finance')
  async finance(@Headers('authorization') authorization?: string, @Query() query?: Record<string, unknown>) {
    await this.auth.authenticate(authorization, 'admin');
    return this.reports.finance(query ?? {});
  }
}

@Module({ imports: [AuthModule], providers: [ReportsService], controllers: [ReportsController] })
export class ReportsModule {}
