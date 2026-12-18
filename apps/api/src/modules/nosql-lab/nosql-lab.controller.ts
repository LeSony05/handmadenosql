import { BadRequestException, Body, Controller, Delete, Get, Headers, Inject, Ip, Param, Patch, Post, Query } from '@nestjs/common';
import { PublicOrderLookupSchema, PublicOrderVerifySchema } from '@handmade/shared-types';
import { AuthService } from '../auth/auth.service.js';
import { NosqlLabService } from './nosql-lab.service.js';

@Controller('nosql-lab')
export class NosqlLabController {
  constructor(
    @Inject(NosqlLabService)
    private readonly nosqlLabService: NosqlLabService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Get('overview')
  async getOverview(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.getOverview();
  }

  @Get('dashboard')
  async getDashboard(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.getAdminDashboard();
  }

  @Delete('redis/cache')
  async flushCache(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.flushRedisProductCache();
  }

  @Get('leaderboard')
  async getLeaderboard(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 6;
    return this.nosqlLabService.getLeaderboard(Number.isFinite(parsed) ? parsed : 6);
  }

  @Post('leaderboard/bump')
  async bumpLeaderboard(@Body() body: { productSlug?: string; delta?: number }, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.bumpLeaderboard(body.productSlug ?? '', body.delta ?? 1);
  }

  @Get('flash-sale')
  async getFlashSale() {
    return this.nosqlLabService.getFlashSale();
  }

  @Post('flash-sale/claim')
  async claimFlashSale(@Body() body: { slug?: string }, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.nosqlLabService.claimFlashSale(body.slug ?? '', actor.sub);
  }

  @Post('flash-sale/reset')
  async resetFlashSale(
    @Body() body: { slug?: string; slots?: number; ttlHours?: number },
    @Headers('authorization') authorization?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.resetFlashSaleSlot(
      body.slug ?? '',
      body.slots,
      body.ttlHours ?? 6,
    );
  }

  @Get('wishlist')
  async getWishlist(@Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.nosqlLabService.getWishlist(actor.sub);
  }

  @Post('wishlist/toggle')
  async toggleWishlist(@Body() body: { productSlug?: string }, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.nosqlLabService.toggleWishlist(
      actor.sub,
      body.productSlug ?? '',
    );
  }

  @Post('orders/track/request')
  async requestOrderLookup(@Body() body: unknown, @Ip() ip: string) {
    const parsed = PublicOrderLookupSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Cần mã đơn và email hợp lệ');
    return this.nosqlLabService.requestOrderLookup(parsed.data.orderCode, parsed.data.email, ip);
  }

  @Post('orders/track/verify')
  async verifyOrderLookup(@Body() body: unknown, @Ip() ip: string) {
    const parsed = PublicOrderVerifySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Mã xác thực không hợp lệ');
    return this.nosqlLabService.verifyOrderLookup(parsed.data.orderCode, parsed.data.email, parsed.data.otp, ip);
  }

  @Get('orders/track/:orderCode')
  async trackOrder(@Param('orderCode') orderCode: string, @Headers('x-order-lookup-token') token?: string) {
    return this.nosqlLabService.trackOrderPublic(orderCode, token);
  }

  @Get('users')
  async listUsers(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    const items = await this.nosqlLabService.listUsersSummary();
    return { items };
  }

  @Get('pending-counts')
  async getPendingCounts(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin', 'order_staff', 'delivery', 'artisan', 'stock_staff');
    return this.nosqlLabService.getPendingCounts();
  }

  @Patch('users/:id/role')
  async updateUserRole(
    @Param('id') id: string,
    @Body() body: { role?: string },
    @Headers('authorization') authorization?: string,
  ) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.updateUserRole(id, body.role ?? '', actor.sub);
  }
}
