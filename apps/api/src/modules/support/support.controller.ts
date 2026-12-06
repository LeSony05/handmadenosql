import { Body, Controller, Get, Headers, Inject, Param, Patch, Post } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { SupportService } from './support.service.js';

@Controller('support/tickets')
export class SupportController {
  constructor(@Inject(SupportService) private readonly support: SupportService,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Post()
  create(@Body() body: unknown) { return this.support.create(body); }

  @Get()
  async list(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.support.list();
  }

  @Patch(':id')
  async updateStatus(@Param('id') id: string, @Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.support.updateStatus(id, body);
  }
}
