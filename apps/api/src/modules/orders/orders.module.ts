import { Inject, Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { OrderDetail } from '@handmade/shared-types';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module.js';
import { ActivityLogsService } from '../activity-logs/activity-logs.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { RedisModule } from '../../database/redis/redis.module.js';
import { VnpayService } from './vnpay.service.js';
import { VnpayExpiryWorker } from './vnpay-expiry.worker.js';
import { Review, ReviewSchema } from '../reviews/review.schema.js';
import { CartsModule } from '../carts/carts.module.js';
import { CartsService } from '../carts/carts.service.js';
import { ProductsModule } from '../products/products.module.js';
import { VouchersModule } from '../vouchers/vouchers.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { EmailService } from '../notifications/email.service.js';
import { renderEmail } from '../notifications/email-templates.js';
import { loadEnvironment } from '../../config/environment.js';
import { RecommendationsModule } from '../recommendations/recommendations.module.js';
import {
  NEO4J_RECOMMENDATION_GRAPH,
  type Neo4jRecommendationGraphPort,
} from '../recommendations/recommendations.service.js';
import { Order, type OrderDocument, OrderSchema } from './order.schema.js';
import { PaymentTransaction, PaymentTransactionSchema } from './payment-transaction.schema.js';
import { StockMovement, StockMovementSchema } from './stock-movement.schema.js';
import { CodSettlement, CodSettlementSchema } from './cod-settlement.schema.js';
import { OrdersController } from './orders.controller.js';
import { DeliveryController } from './delivery.controller.js';
import { DeliveryService } from './delivery.service.js';
import { GuestCheckoutService } from './guest-checkout.service.js';
import { MongooseOrdersRepository, ORDERS_REPOSITORY } from './orders.repository.js';
import {
  ORDER_SIDE_EFFECTS_PORT,
  type OrderSideEffectsPort,
  OrdersService,
} from './orders.service.js';

@Injectable()
export class BestEffortOrderSideEffectsAdapter implements OrderSideEffectsPort {
  constructor(
    @Inject(CartsService)
    private readonly cartsService: CartsService,
    @Inject(ActivityLogsService)
    private readonly activityLogsService: ActivityLogsService,
    @Inject(NEO4J_RECOMMENDATION_GRAPH)
    private readonly neo4jGraph: Neo4jRecommendationGraphPort,
    @Inject(EmailService) private readonly email: EmailService,
  ) {}

  async onOrderCommitted(order: OrderDetail, guestSessionId?: string): Promise<void> {
    if (order.customerEmail) {
      const trackingUrl = new URL('/orders/track', loadEnvironment().webPublicUrl);
      trackingUrl.searchParams.set('code', order.orderCode);
      await this.email.enqueue('order-confirmation', { to: order.customerEmail,
        ...renderEmail('order-confirmation', { order, trackingUrl: trackingUrl.toString() }) }).catch(() => undefined);
    }
    const actorId = order.userId ?? guestSessionId ?? 'guest';

    if (order.userId) {
      await this.cartsService.removePurchasedItems('user', order.userId, order.items).catch(() => undefined);
    }
    if (guestSessionId) {
      await this.cartsService.removePurchasedItems('guest', guestSessionId, order.items).catch(() => undefined);
    }

    await this.activityLogsService
      .recordActivity({
        actorId,
        actionType: 'PLACE_ORDER',
        productSlug: order.items[0]?.productSlug,
        metadata: {
          orderCode: order.orderCode,
          totalVnd: String(order.totalVnd),
        },
      })
      .catch(() => undefined);

    for (const item of order.items) {
      await this.neo4jGraph
        .recordInteraction({
          userId: actorId,
          productSlug: item.productSlug,
          relation: 'PURCHASED',
        })
        .catch(() => undefined);
    }
  }
}

@Module({
  imports: [
    AuthModule,
    RedisModule,
    ProductsModule,
    VouchersModule,
    ShippingModule,
    NotificationsModule,
    CartsModule,
    ActivityLogsModule,
    RecommendationsModule,
    MongooseModule.forFeature([{ name: Order.name, schema: OrderSchema }, { name: Review.name, schema: ReviewSchema },
      { name: PaymentTransaction.name, schema: PaymentTransactionSchema },
      { name: StockMovement.name, schema: StockMovementSchema },
      { name: CodSettlement.name, schema: CodSettlementSchema }]),
  ],
  controllers: [OrdersController, DeliveryController],
  providers: [
    VnpayService,
    VnpayExpiryWorker,
    MongooseOrdersRepository,
    {
      provide: ORDERS_REPOSITORY,
      useExisting: MongooseOrdersRepository,
    },
    BestEffortOrderSideEffectsAdapter,
    {
      provide: ORDER_SIDE_EFFECTS_PORT,
      useExisting: BestEffortOrderSideEffectsAdapter,
    },
    OrdersService,
    DeliveryService,
    GuestCheckoutService,
  ],
  exports: [OrdersService, ORDERS_REPOSITORY, MongooseModule],
})
export class OrdersModule implements OnModuleInit {
  constructor(
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_CATALOG_SEED === 'true') return;
    try {
      const count = await this.orderModel.countDocuments().exec();
      if (count > 0) return;

      await this.orderModel.create([
        {
          orderCode: 'ML-1048',
          userId: 'user-minh-anh',
          customerEmail: 'minhanh@email.com',
          status: 'PENDING',
          paymentMethod: 'COD',
          shippingAddress: {
            recipientName: 'Minh Anh',
            phone: '0902345678',
            street: '12 Nguyễn Văn Bảo, Phường 4',
            district: 'Gò Vấp',
            city: 'TP. Hồ Chí Minh',
          },
          items: [
            {
              productId: 'seed-1',
              productSlug: 'len-milk-cotton-125g',
              productCode: 'LEN-001',
              productName: 'Len Milk Cotton 125g',
              variantSku: 'LEN-001-CORAL-125',
              variantLabel: 'Cam san hô • 125g',
              unitPriceVnd: 68000,
              quantity: 1,
              lineTotalVnd: 68000,
              visualTheme: 'coral',
            },
          ],
          subtotalVnd: 68000,
          shippingFeeVnd: 30000,
          totalVnd: 98000,
          inventoryRestored: false,
        },
        {
          orderCode: 'ML-1026',
          userId: 'user-thu-ha',
          customerEmail: 'thuha@email.com',
          status: 'COMPLETED',
          paymentMethod: 'COD',
          shippingAddress: {
            recipientName: 'Thu Hà',
            phone: '0913456789',
            street: '81 Cách Mạng Tháng 8',
            district: 'Quận 3',
            city: 'TP. Hồ Chí Minh',
          },
          items: [
            {
              productId: 'seed-2',
              productSlug: 'bo-kit-moc-tulip',
              productCode: 'KIT-014',
              productName: 'Bộ kit móc Tulip',
              variantSku: 'KIT-014-ROSE',
              variantLabel: 'Hồng phấn • Bộ đầy đủ',
              unitPriceVnd: 159000,
              quantity: 1,
              lineTotalVnd: 159000,
              visualTheme: 'mint',
            },
          ],
          subtotalVnd: 159000,
          shippingFeeVnd: 30000,
          totalVnd: 189000,
          inventoryRestored: false,
        },
      ]);
    } catch {
      // ignore seed errors in isolated tests
    }
  }
}
