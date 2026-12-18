import { Body, Controller, Get, Headers, Inject, Param, Patch, Post } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { ReturnsService } from './returns.service.js';

@Controller('returns')
export class ReturnsController {
  constructor(@Inject(ReturnsService) private readonly returns: ReturnsService,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Post()
  async create(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.returns.create(body, actor.sub);
  }

  @Get()
  async list(@Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer', 'admin');
    return this.returns.list(['admin', 'owner'].includes(actor.role) ? undefined : actor.sub);
  }

  @Patch(':id/cancel')
  async cancel(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.returns.cancelRequest(id, actor.sub);
  }

  @Patch(':id/review')
  async review(@Param('id') id: string, @Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.returns.review(id, body, actor.sub, actor.role as 'admin' | 'owner');
  }
}
