import { Body, Controller, Delete, Get, Headers, Inject, Param, Post, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
  ) {}

  @Post('register')
  async register(@Body() body: unknown) {
    return this.authService.register(body);
  }

  @Post('login')
  async login(@Body() body: unknown) {
    return this.authService.login(body);
  }

  @Get('me')
  async getCurrentUser(@Headers('authorization') authHeader?: string) {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Thiếu Bearer token');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    return this.authService.verifyAccessToken(token);
  }

  @Get('users')
  async listUsers(@Headers('authorization') authorization?: string) {
    this.authService.authenticate(authorization, 'admin');
    return this.authService.listUsers();
  }

  @Post('artisans')
  async createArtisan(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    this.authService.authenticate(authorization, 'admin');
    const { user } = await this.authService.register(body, 'artisan');
    return user;
  }

  @Get('addresses')
  async getAddresses(@Headers('authorization') authorization?: string) {
    return this.authService.getAddresses(this.authService.authenticate(authorization, 'customer').sub);
  }

  @Post('addresses')
  async addAddress(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    return this.authService.addAddress(this.authService.authenticate(authorization, 'customer').sub, body);
  }

  @Delete('addresses/:id')
  async removeAddress(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    return this.authService.removeAddress(this.authService.authenticate(authorization, 'customer').sub, id);
  }
}
