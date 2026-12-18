import { Body, Controller, Get, Headers, Inject, Param, Patch, Post } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { StudioProjectsService } from './studio-projects.service.js';

@Controller('studio-projects')
export class StudioProjectsController {
  constructor(@Inject(StudioProjectsService) private readonly projects: StudioProjectsService,
    @Inject(AuthService) private readonly auth: AuthService) {}

  @Get()
  list() { return this.projects.list(); }

  @Get('admin')
  async listAdmin(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.projects.list(true);
  }

  @Post()
  async create(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.projects.create(body);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.projects.update(id, body);
  }
}
