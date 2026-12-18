import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, Inject, Ip, NotFoundException,
  Param, Patch, Post, Query, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { AuthService, type JwtClaims } from '../auth/auth.service.js';
import { OrdersService } from './orders.service.js';
import { VnpayService } from './vnpay.service.js';
import { CreateOrderInputSchema, CreateShipmentInputSchema } from '@handmade/shared-types';
import { GhnCarrierAdapter, CarrierTransientError } from '../shipping/carriers/ghn.adapter.js';
import { ManualCarrierAdapter } from '../shipping/carriers/manual.adapter.js';
import { loadEnvironment } from '../../config/environment.js';
import { guestCookieId } from '../carts/carts.controller.js';
import { CartsService } from '../carts/carts.service.js';
import { GuestCheckoutService } from './guest-checkout.service.js';

@Controller('orders')
export class OrdersController {
  constructor(
    @Inject(OrdersService) private readonly ordersService: OrdersService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(VnpayService) private readonly vnpay: VnpayService,
    @Inject(GhnCarrierAdapter) private readonly ghn: GhnCarrierAdapter,
    @Inject(ManualCarrierAdapter) private readonly manualCarrier: ManualCarrierAdapter,
    @Inject(CartsService) private readonly carts: CartsService,
    @Inject(GuestCheckoutService) private readonly guestCheckout: GuestCheckoutService,
  ) {}

  private requireGuestSession(raw: unknown, cookie?: string): string {
    const sessionId = typeof raw === 'string' ? raw : '';
    if (guestCookieId(cookie) !== sessionId) throw new UnauthorizedException('Phiên giỏ khách không hợp lệ');
    return sessionId;
  }

  @Post('guest/email/request')
  async requestGuestEmail(@Body() body: Record<string, unknown>, @Headers('cookie') cookie: string | undefined,
    @Ip() ip: string) {
    this.requireGuestSession(body?.guestSessionId, cookie);
    const cart = await this.carts.getCart('guest', body.guestSessionId as string);
    if (!cart.items.length) throw new BadRequestException('Giỏ hàng đang trống');
    return this.guestCheckout.requestContact(body, ip);
  }

  @Post('guest/email/verify')
  async verifyGuestEmail(@Body() body: Record<string, unknown>, @Headers('cookie') cookie: string | undefined,
    @Ip() ip: string) {
    this.requireGuestSession(body?.guestSessionId, cookie);
    return this.guestCheckout.verifyContact(body, ip);
  }

  @Post('guest/preview')
  async guestPreview(@Body() body: Record<string, unknown>, @Headers('cookie') cookie?: string) {
    const guestSessionId = this.requireGuestSession(body?.guestSessionId, cookie);
    if (body?.voucherCode || body?.paymentMethod !== 'COD' ||
      (Array.isArray(body?.items) && body.items.some((item) => item && typeof item === 'object' &&
        'customOptions' in item && item.customOptions))) {
      throw new BadRequestException('Khách vãng lai chỉ mua hàng có sẵn bằng COD, không dùng voucher tài khoản');
    }
    return this.ordersService.previewOrder(body, `guest:${guestSessionId}`);
  }

  @Post('guest/checkout')
  async guestPlaceOrder(@Body() body: Record<string, unknown>, @Headers('cookie') cookie: string | undefined,
    @Headers('x-guest-checkout-token') token: string | undefined,
    @Headers('idempotency-key') idempotencyKey?: string) {
    const guestSessionId = this.requireGuestSession(body?.guestSessionId, cookie);
    const customerEmail = await this.guestCheckout.verifiedEmail(token, guestSessionId);
    const parsed = CreateOrderInputSchema.safeParse({ ...body, userId: undefined, customerEmail,
      guestSessionId, paymentMethod: 'COD' });
    if (!parsed.success || body?.paymentMethod !== 'COD' || parsed.data.voucherCode ||
      parsed.data.items.some((item) => item.customOptions && Object.values(item.customOptions).some(Boolean))) {
      throw new BadRequestException('Khách vãng lai chỉ mua hàng có sẵn bằng COD');
    }
    const cart = await this.carts.getCart('guest', guestSessionId);
    const lines = parsed.data.items.map((item) => `${item.productSlug}:${item.variantSku ?? ''}:${item.quantity}`).sort();
    const saved = cart.items.map((item) => `${item.productSlug}:${item.variantSku}:${item.quantity}`).sort();
    if (JSON.stringify(lines) !== JSON.stringify(saved) &&
      (!idempotencyKey || !await this.ordersService.hasGuestIdempotency(guestSessionId, idempotencyKey))) {
      throw new ConflictException('Giỏ hàng đã thay đổi; vui lòng kiểm tra lại');
    }
    return this.ordersService.placeOrder(parsed.data, idempotencyKey);
  }

  private async orderForActor(codeOrId: string, actor: JwtClaims) {
    const order = await this.ordersService.getOrder(codeOrId);
    if (
      actor.role === 'admin' || actor.role === 'owner' || actor.role === 'order_staff' ||
      (actor.role === 'customer' && order.userId === actor.sub) ||
      (actor.role === 'artisan' && order.craftingAssignedTo?.artisanId === actor.sub)
    ) return order;
    throw new NotFoundException('Không tìm thấy đơn hàng');
  }

  @Get()
  async listOrders(@Headers('authorization') authorization?: string, @Query('userId') userId?: string) {
    const actor = await this.auth.authenticate(authorization);
    if (actor.role === 'artisan') return this.ordersService.listArtisanOrders(actor.sub);
    if (actor.role === 'delivery') throw new ForbiddenException('Dùng mục Bộ phận giao hàng để xem đơn được phân công');
    return this.ordersService.listOrders(['admin', 'owner', 'order_staff'].includes(actor.role) ? userId : actor.sub);
  }

  @Get('analytics')
  async getAnalytics(
    @Headers('authorization') authorization?: string,
    @Query('year') rawYear?: string, @Query('quarter') rawQuarter?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    if (rawYear !== undefined && !/^20\d{2}$/.test(rawYear) ||
      rawQuarter !== undefined && !/^[1-4]$/.test(rawQuarter)) {
      throw new BadRequestException('Năm hoặc quý không hợp lệ');
    }
    return this.ordersService.getAnalytics(rawYear ? Number(rawYear) : undefined, rawQuarter ? Number(rawQuarter) : undefined);
  }

  @Get('payment-methods')
  getPaymentMethods() {
    return { vnpaySandbox: this.vnpay.isAvailable() };
  }

  @Post('preview')
  async preview(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.ordersService.previewOrder(body, actor.sub);
  }

  @Get('vnpay/ipn')
  async handleVnpayIpn(@Query() query: Record<string, unknown>) {
    const notification = this.vnpay.verifyNotification(query);
    let code = '97';
    if (notification) {
      try {
        code = await this.ordersService.recordVnpayPayment(
          notification.id, notification.amount, notification.transactionNo, notification.successful,
          { source: 'IPN', responseCode: notification.responseCode, transactionStatus: notification.transactionStatus,
            bankCode: notification.bankCode, payDate: notification.payDate },
        );
      } catch {
        code = '99';
      }
    }
    const messages: Record<string, string> = {
      '00': 'Confirm Success', '01': 'Order not found', '02': 'Order already confirmed',
      '04': 'Invalid amount', '97': 'Invalid signature', '99': 'Unknown error',
    };
    return { RspCode: code, Message: messages[code] };
  }

  @Get('vnpay/verify-return')
  async verifyVnpayReturn(@Query() query: Record<string, unknown>) {
    return this.ordersService.verifyVnpayReturn(query);
  }

  @Post(':codeOrId/reconcile-payment')
  async reconcilePayment(@Param('codeOrId') codeOrId: string, @Ip() ip: string, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.ordersService.reconcilePayment(codeOrId, ip);
  }

  @Post(':codeOrId/retry-payment')
  async retryPayment(@Param('codeOrId') codeOrId: string, @Ip() ip: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    const order = await this.orderForActor(codeOrId, actor);
    if (order.paymentMethod !== 'VNPAY_QR' || order.status !== 'PENDING' || order.paymentStatus !== 'PENDING' ||
      !order.paymentExpiresAt || new Date(order.paymentExpiresAt).getTime() <= Date.now()) {
      throw new BadRequestException('Đơn không thể thanh toán lại; vui lòng tạo đơn mới');
    }
    return { paymentUrl: this.vnpay.checkoutUrl(order, ip) };
  }

  @Get(':codeOrId/tracking')
  async getOrderTracking(@Param('codeOrId') codeOrId: string, @Headers('authorization') authorization?: string) {
    await this.orderForActor(codeOrId, await this.auth.authenticate(authorization));
    return this.ordersService.getOrderTracking(codeOrId);
  }

  @Get(':codeOrId')
  async getOrder(@Param('codeOrId') codeOrId: string, @Headers('authorization') authorization?: string) {
    return this.orderForActor(codeOrId, await this.auth.authenticate(authorization));
  }

  @Post(['', 'checkout'])
  async placeOrder(
    @Body() body: Record<string, unknown>, @Ip() ip: string, @Headers('authorization') authorization?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    if (body?.paymentMethod === 'VNPAY_QR' && !this.vnpay.isAvailable()) {
      throw new ServiceUnavailableException('VNPAY Sandbox chưa được cấu hình');
    }
    const order = await this.ordersService.placeOrder({ ...body, userId: actor.sub, customerEmail: actor.email }, idempotencyKey);
    return order.paymentMethod === 'VNPAY_QR' ? { ...order, paymentUrl: this.vnpay.checkoutUrl(order, ip) } : order;
  }

  @Post(':codeOrId/cancel')
  async cancelOrder(@Param('codeOrId') codeOrId: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer', 'admin');
    await this.orderForActor(codeOrId, actor);
    return this.ordersService.cancelOrder(codeOrId, ['admin', 'owner'].includes(actor.role) ? 'admin' : 'customer', actor.sub);
  }

  @Post(':codeOrId/shipment')
  async createShipment(@Param('codeOrId') codeOrId: string, @Body() body: unknown,
    @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    const order = await this.orderForActor(codeOrId, actor);
    if (order.status === 'SHIPPING' && order.shipping?.carrierCode === 'GHN') return order;
    if (order.status !== 'PACKAGING') throw new ConflictException('Chỉ tạo vận đơn khi đơn đã đóng gói');
    if (order.deliveryAssignedTo) throw new ConflictException('Đơn đã phân công cho nhân viên giao hàng của shop');
    const parsed = CreateShipmentInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Kích thước kiện hàng không hợp lệ');
    let shipment;
    try {
      if (!loadEnvironment().ghnEnabled) throw new CarrierTransientError('GHN chưa được bật');
      shipment = await this.ghn.createShipment(order, parsed.data);
    } catch (error) {
      if (!(error instanceof CarrierTransientError)) throw error;
      if (!parsed.data.manualTrackingNumber) throw new ServiceUnavailableException('GHN tạm thời không hoạt động; nhập mã vận đơn thủ công để tiếp tục');
      shipment = await this.manualCarrier.createShipment(order, parsed.data);
    }
    return this.ordersService.updateOrderStatus(codeOrId, { status: 'SHIPPING',
      trackingNumber: shipment.trackingNumber, carrierCode: shipment.carrierCode,
      estimatedDeliveryDate: shipment.estimatedDeliveryDate }, `${actor.role}:${actor.sub}`);
  }

  @Post(':codeOrId/shipment-label')
  async shipmentLabel(@Param('codeOrId') codeOrId: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    const order = await this.orderForActor(codeOrId, actor);
    if (order.shipping?.carrierCode !== 'GHN' || !order.trackingNumber) throw new ConflictException('Đơn chưa có vận đơn GHN');
    return { url: await this.ghn.printLabelUrl(order.trackingNumber) };
  }

  @Patch(':codeOrId/status')
  async updateOrderStatus(
    @Param('codeOrId') codeOrId: string,
    @Body() body: Record<string, unknown>,
    @Headers('authorization') authorization?: string,
  ) {
    const actor = await this.auth.authenticate(authorization, 'admin', 'order_staff', 'artisan');
    if (actor.role === 'order_staff') {
      const allowedStatuses = ['CONFIRMED', 'PACKAGING', 'SHIPPING', 'DELIVERED'];
      const allowedFields = ['status', 'note', 'trackingNumber', 'carrierCode'];
      if (!allowedStatuses.includes(String(body?.status)) || Object.keys(body ?? {}).some((key) => !allowedFields.includes(key))) {
        throw new ForbiddenException('Nhân viên đơn hàng chỉ được cập nhật tiến độ giao nhận thông thường');
      }
    }
    const order = await this.orderForActor(codeOrId, actor);
    if (actor.role === 'artisan' && (body?.status !== 'PACKAGING' || body.craftingAssignedTo)) {
      throw new ForbiddenException('Thợ chỉ được bàn giao đơn được giao sang đóng gói');
    }
    if (order.deliveryAssignedTo && (body?.status === 'DELIVERED' || body?.status === 'DELIVERY_FAILED' ||
      body?.status === 'SHIPPING' && order.status === 'PACKAGING')) {
      throw new ConflictException('Nhân viên được phân công cần cập nhật giao hàng tại mục Bộ phận giao hàng');
    }
    if (body?.status === 'CRAFTING' && body.craftingAssignedTo) {
      const assignment = body.craftingAssignedTo as { artisanId?: unknown };
      if (typeof assignment.artisanId !== 'string') throw new ForbiddenException('Cần chọn thợ thủ công');
      body = { ...body, craftingAssignedTo: {
        ...assignment, artisanName: await this.auth.getArtisanName(assignment.artisanId),
      } };
    }
    return this.ordersService.updateOrderStatus(codeOrId, body, `${actor.role}:${actor.sub}`);
  }

  @Patch(':codeOrId/cod-status')
  async updateCodStatus(@Param('codeOrId') codeOrId: string, @Body() body: unknown,
    @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.ordersService.updateCodStatus(codeOrId, body, actor.sub);
  }

  @Patch(':codeOrId/crafting-progress')
  async updateCraftingProgress(
    @Param('codeOrId') codeOrId: string, @Body() body: unknown, @Headers('authorization') authorization?: string,
  ) {
    const actor = await this.auth.authenticate(authorization, 'admin', 'artisan');
    const order = await this.orderForActor(codeOrId, actor);
    return this.ordersService.updateCraftingProgress(order.id, body, `${actor.role}:${actor.sub}`);
  }
}
