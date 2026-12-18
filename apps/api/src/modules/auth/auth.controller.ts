import { Body, Controller, Delete, Get, Headers, Inject, Ip, Param, Post, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { EmailLoginService } from './email-login.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
    @Inject(EmailLoginService)
    private readonly emailLogin: EmailLoginService,
  ) {}

  @Post('register')
  async register(@Body() body: unknown) {
    return this.authService.register(body);
  }

  @Post('login')
  async login(@Body() body: unknown, @Ip() ip: string) {
    return this.authService.login(body, ip);
  }

  @Post('login/email/request')
  async requestEmailLogin(@Body() body: unknown, @Ip() ip: string) {
    return this.emailLogin.requestCode(body, ip);
  }

  @Post('login/email/verify')
  async verifyEmailLogin(@Body() body: unknown, @Ip() ip: string) {
    return this.emailLogin.verifyCode(body, ip);
  }

  @Post('login/mfa')
  async verifyStaffMfa(@Body() body: unknown, @Ip() ip: string) {
    return this.authService.verifyStaffMfa(body, ip);
  }

  @Post('verify-email')
  async verifyEmail(@Body() body: unknown) { return this.authService.verifyEmail(body); }

  @Post('resend-verification')
  async resendVerification(@Body() body: unknown) { return this.authService.resendVerification(body); }

  @Post('forgot-password')
  async forgotPassword(@Body() body: unknown) { return this.authService.forgotPassword(body); }

  @Post('reset-password')
  async resetPassword(@Body() body: unknown) { return this.authService.resetPassword(body); }

  @Post('change-password')
  async changePassword(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.authService.authenticate(authorization);
    return this.authService.changePassword(actor.sub, body);
  }

  @Post('refresh')
  async refresh(@Body() body: unknown) { return this.authService.refresh(body); }

  @Post('logout')
  async logout(@Body() body: unknown) { return this.authService.logout(body); }

  @Post('logout-all')
  async logoutAll(@Headers('authorization') authorization?: string) {
    const actor = await this.authService.authenticate(authorization);
    return this.authService.logoutAll(actor.sub);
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
    await this.authService.authenticate(authorization, 'admin');
    return this.authService.listUsers();
  }

  @Post('artisans')
  async createArtisan(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.authService.authenticate(authorization, 'admin');
    const { user } = await this.authService.register(body, 'artisan');
    return user;
  }

  @Post('delivery-staff')
  async createDeliveryStaff(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.authService.authenticate(authorization, 'admin');
    const { user } = await this.authService.register(body, 'delivery');
    return user;
  }

  @Post('order-staff')
  async createOrderStaff(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.authService.authenticate(authorization, 'admin');
    const { user } = await this.authService.register(body, 'order_staff');
    return user;
  }

  @Post('stock-staff')
  async createStockStaff(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.authService.authenticate(authorization, 'admin');
    const { user } = await this.authService.register(body, 'stock_staff');
    return user;
  }

  @Get('addresses')
  async getAddresses(@Headers('authorization') authorization?: string) {
    return this.authService.getAddresses((await this.authService.authenticate(authorization, 'customer')).sub);
  }

  @Post('addresses')
  async addAddress(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    return this.authService.addAddress((await this.authService.authenticate(authorization, 'customer')).sub, body);
  }

  @Delete('addresses/:id')
  async removeAddress(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    return this.authService.removeAddress((await this.authService.authenticate(authorization, 'customer')).sub, id);
  }
}
