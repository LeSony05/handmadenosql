import { BadRequestException, Body, Controller, Get, Headers, Inject, Param, Patch } from '@nestjs/common';
import { AssignDeliveryInputSchema, DeliveryActionInputSchema } from '@handmade/shared-types';
import { AuthService } from '../auth/auth.service.js';
import { DeliveryService } from './delivery.service.js';

@Controller('delivery')
export class DeliveryController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DeliveryService) private readonly delivery: DeliveryService,
  ) {}

  @Get('orders')
  async myOrders(@Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'delivery');
    return { items: await this.delivery.assignedTo(actor.sub) };
  }

  @Get('dispatch')
  async dispatch(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return { items: await this.delivery.dispatchBoard() };
  }

  @Patch('orders/:orderCode/assign')
  async assign(@Param('orderCode') orderCode: string, @Body() raw: unknown,
    @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    const input = AssignDeliveryInputSchema.safeParse(raw);
    if (!input.success) throw new BadRequestException('Cần chọn nhân viên giao hàng');
    const name = await this.auth.getDeliveryName(input.data.driverId);
    return this.delivery.assign(orderCode, input.data.driverId, name, actor.sub);
  }

  @Patch('orders/:orderCode/action')
  async act(@Param('orderCode') orderCode: string, @Body() raw: unknown,
    @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'delivery');
    const input = DeliveryActionInputSchema.safeParse(raw);
    if (!input.success) throw new BadRequestException('Thao tác giao hàng không hợp lệ');
    return this.delivery.act(orderCode, actor.sub, input.data);
  }
}
