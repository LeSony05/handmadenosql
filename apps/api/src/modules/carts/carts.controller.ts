import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { CartsService } from './carts.service.js';

@Controller('carts')
export class CartsController {
  constructor(
    @Inject(CartsService)
    private readonly cartsService: CartsService,
    @Inject(AuthService)
    private readonly auth: AuthService,
  ) {}

  private async requireOwner(userId: string, authorization?: string) {
    if ((await this.auth.authenticate(authorization, 'customer')).sub !== userId) {
      throw new ForbiddenException('Giỏ hàng thuộc về tài khoản khác');
    }
  }

  @Get('guest/:sessionId')
  async getGuestCart(@Param('sessionId') sessionId: string) {
    return this.cartsService.getCart('guest', sessionId);
  }

  @Post('guest/:sessionId/items')
  async addGuestCartItem(@Param('sessionId') sessionId: string, @Body() body: unknown) {
    return this.cartsService.upsertCartItem('guest', sessionId, body);
  }

  @Patch('guest/:sessionId/items')
  async setGuestCartQuantity(@Param('sessionId') sessionId: string, @Body() body: unknown) {
    return this.cartsService.setQuantity('guest', sessionId, body);
  }

  @Delete('guest/:sessionId/items/:productSlug')
  async removeGuestCartItem(
    @Param('sessionId') sessionId: string,
    @Param('productSlug') productSlug: string,
  ) {
    return this.cartsService.removeCartItem('guest', sessionId, productSlug);
  }

  @Get('user/:userId')
  async getUserCart(@Param('userId') userId: string, @Headers('authorization') authorization?: string) {
    await this.requireOwner(userId, authorization);
    return this.cartsService.getCart('user', userId);
  }

  @Post('user/:userId/items')
  async addUserCartItem(
    @Param('userId') userId: string, @Body() body: unknown, @Headers('authorization') authorization?: string,
  ) {
    await this.requireOwner(userId, authorization);
    return this.cartsService.upsertCartItem('user', userId, body);
  }

  @Patch('user/:userId/items')
  async setUserCartQuantity(
    @Param('userId') userId: string, @Body() body: unknown, @Headers('authorization') authorization?: string,
  ) {
    await this.requireOwner(userId, authorization);
    return this.cartsService.setQuantity('user', userId, body);
  }

  @Delete('user/:userId/items/:productSlug')
  async removeUserCartItem(
    @Param('userId') userId: string,
    @Param('productSlug') productSlug: string,
    @Headers('authorization') authorization?: string,
  ) {
    await this.requireOwner(userId, authorization);
    return this.cartsService.removeCartItem('user', userId, productSlug);
  }

  @Post('merge')
  async mergeGuestCart(@Body() body: Record<string, unknown>, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.cartsService.mergeGuestCart({ ...body, userId: actor.sub });
  }
}
