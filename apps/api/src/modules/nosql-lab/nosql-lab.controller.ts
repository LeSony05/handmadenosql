import { BadRequestException, Body, Controller, Delete, Get, Headers, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { PublicOrderLookupSchema } from '@handmade/shared-types';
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

  @Get('orders/track/:orderCode')
  async trackOrder(@Param('orderCode') orderCode: string, @Query('phoneLast4') phoneLast4?: string, @Query('email') email?: string) {
    const parsed = PublicOrderLookupSchema.safeParse({ orderCode, phoneLast4, email });
    if (!parsed.success) throw new BadRequestException({ message: 'Cần mã đơn và email hoặc 4 số cuối điện thoại', fieldErrors: parsed.error.flatten().fieldErrors });
    return this.nosqlLabService.trackOrderPublic(parsed.data.orderCode, parsed.data.phoneLast4, parsed.data.email);
  }

  @Get('users')
  async listUsers(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    const items = await this.nosqlLabService.listUsersSummary();
    return { items };
  }

  @Patch('users/:id/role')
  async updateUserRole(
    @Param('id') id: string,
    @Body() body: { role?: string },
    @Headers('authorization') authorization?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    return this.nosqlLabService.updateUserRole(id, body.role ?? '');
  }
}
