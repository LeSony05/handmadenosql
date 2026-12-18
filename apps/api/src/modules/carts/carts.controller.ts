import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  UnauthorizedException,
  Param,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { loadEnvironment } from '../../config/environment.js';
import { CartsService, GUEST_CART_TTL_SECONDS } from './carts.service.js';

const COOKIE_NAME = 'may_len_guest_cart';
const DEV_COOKIE_SECRET = randomBytes(48).toString('hex');
export function guestCookieId(cookie?: string): string | null {
  const value = cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
  if (!value) return null;
  const [id, signature] = value.split('.');
  if (!id || !signature || !/^[a-f0-9]{64}$/.test(id) || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const expected = createHmac('sha256', loadEnvironment().jwtSecret || DEV_COOKIE_SECRET).update(id).digest('hex');
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? id : null;
}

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

  private requireGuest(sessionId: string, cookie?: string) {
    if (guestCookieId(cookie) !== sessionId) {
      throw new UnauthorizedException('Phiên giỏ khách không hợp lệ');
    }
  }

  @Post('guest-session')
  startGuestSession(@Headers('cookie') cookie: string | undefined, @Res({ passthrough: true }) response: Response) {
    const sessionId = guestCookieId(cookie) ?? randomBytes(32).toString('hex');
    const signature = createHmac('sha256', loadEnvironment().jwtSecret || DEV_COOKIE_SECRET).update(sessionId).digest('hex');
    response.cookie(COOKIE_NAME, `${sessionId}.${signature}`, { httpOnly: true,
      secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/v1/carts',
      maxAge: GUEST_CART_TTL_SECONDS * 1000 });
    return { sessionId };
  }

  @Get('guest/:sessionId')
  async getGuestCart(@Param('sessionId') sessionId: string, @Headers('cookie') cookie?: string) {
    this.requireGuest(sessionId, cookie);
    return this.cartsService.getCart('guest', sessionId);
  }

  @Post('guest/:sessionId/items')
  async addGuestCartItem(@Param('sessionId') sessionId: string, @Body() body: unknown, @Headers('cookie') cookie?: string) {
    this.requireGuest(sessionId, cookie);
    return this.cartsService.upsertCartItem('guest', sessionId, body);
  }

  @Patch('guest/:sessionId/items')
  async setGuestCartQuantity(@Param('sessionId') sessionId: string, @Body() body: unknown, @Headers('cookie') cookie?: string) {
    this.requireGuest(sessionId, cookie);
    return this.cartsService.setQuantity('guest', sessionId, body);
  }

  @Delete('guest/:sessionId/items/:productSlug')
  async removeGuestCartItem(@Param('sessionId') sessionId: string, @Param('productSlug') productSlug: string,
    @Headers('cookie') cookie?: string) {
    this.requireGuest(sessionId, cookie);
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
  async mergeGuestCart(@Body() body: Record<string, unknown>, @Headers('authorization') authorization?: string,
    @Headers('cookie') cookie?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    this.requireGuest(String(body.guestSessionId ?? ''), cookie);
    return this.cartsService.mergeGuestCart({ ...body, userId: actor.sub });
  }
}
