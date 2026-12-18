import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { CraftService } from './craft.service.js';

@Controller('craft-requests')
export class CraftController {
  constructor(@Inject(CraftService) private readonly craft: CraftService,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Post()
  async create(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.craft.create(body, actor.sub, actor.email);
  }

  @Get('mine')
  async mine(@Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.craft.list(actor.sub);
  }

  @Get()
  async list(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.craft.list();
  }

  @Get(':id')
  async get(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer', 'admin');
    return this.craft.get(id, actor.role === 'customer' ? actor.sub : undefined);
  }

  @Post(':id/quote')
  async quote(@Param('id') id: string, @Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.craft.quote(id, body, actor.sub);
  }

  @Post(':id/accept')
  async accept(@Param('id') id: string, @Body() body: { version?: number }, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.craft.accept(id, actor.sub, body?.version ?? -1);
  }

  @Post(':id/report-deposit')
  async reportDeposit(@Param('id') id: string, @Body() body: { reference?: string }, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.craft.reportDeposit(id, actor.sub, body);
  }

  @Post(':id/cancel')
  async cancel(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.craft.cancelUnpaid(id, actor.sub);
  }

  @Post(':id/reject')
  async reject(@Param('id') id: string, @Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.craft.rejectUnpaid(id, actor.sub, body);
  }

  @Post(':id/confirm-deposit')
  async confirmDeposit(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.craft.confirmDeposit(id, actor.sub);
  }
}
