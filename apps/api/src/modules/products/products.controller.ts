import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { ProductsService } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(
    @Inject(ProductsService)
    private readonly productsService: ProductsService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Get()
  async listProducts(@Query() query: Record<string, unknown>, @Headers('authorization') authorization?: string) {
    if (authorization) await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    return this.productsService.listProducts(authorization ? query : { ...query, status: 'active' });
  }

  @Get('stats')
  async getCatalogStats() {
    return this.productsService.getCatalogStats();
  }

  @Get('search')
  async searchProducts(@Query() query: Record<string, unknown>) {
    return this.productsService.listProducts({
      ...query,
      attribute: typeof query.attribute === 'string' ? [query.attribute] : query.attribute,
      status: 'active',
      facets: 'true',
    });
  }

  @Get(':slug')
  async getProductBySlug(@Param('slug') slug: string, @Headers('authorization') authorization?: string) {
    if (authorization) await this.auth.authenticate(authorization, 'admin', 'stock_staff');
    const product = await this.productsService.getProductBySlug(slug, !authorization);
    if (!authorization && product.status !== 'active') throw new NotFoundException('Không tìm thấy sản phẩm');
    return product;
  }

  @Post()
  async createProduct(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.productsService.createProduct(body, actor.sub);
  }

  @Patch(':id')
  async updateProduct(
    @Param('id') id: string, @Body() body: unknown, @Headers('authorization') authorization?: string,
  ) {
    const actor = await this.auth.authenticate(authorization, 'admin');
    return this.productsService.updateProduct(id, body, actor.sub);
  }

  @Delete(':id')
  async deleteProduct(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.productsService.deleteProduct(id);
  }
}
