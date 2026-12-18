import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, Headers,
  Inject, Injectable, Module, NotFoundException, Param, Patch, Post,
} from '@nestjs/common';
import { InjectConnection, InjectModel, MongooseModule } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import { z } from 'zod';
import {
  CategoryAccentTokenSchema, CategoryTemplateSchema, CreateCategoryInputSchema,
  type CategorySummary, type CreateCategoryInput,
} from '@handmade/shared-types';

const UpdateCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().min(1).max(500).optional(),
  accentToken: CategoryAccentTokenSchema.optional(),
  parentId: z.string().regex(/^[a-fA-F0-9]{24}$/).nullable().optional(),
});
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { Category, type CategoryDocument, CategorySchema } from './category.schema.js';

export const CATEGORIES_REPOSITORY = Symbol('CATEGORIES_REPOSITORY');

export interface CategoriesRepositoryPort {
  findAll(): Promise<CategorySummary[]>;
}

function toCategory(doc: Category & { _id: unknown }): CategorySummary {
  return {
    id: String(doc._id),
    slug: doc.slug,
    name: doc.name,
    description: doc.description,
    accentToken: doc.accentToken,
    productCount: Math.trunc(doc.productCount ?? 0),
    parentId: doc.parentId ?? null,
    ancestors: doc.ancestors ?? [],
    attributeTemplate: doc.attributeTemplate ?? [],
  };
}

@Injectable()
export class MongooseCategoriesRepository implements CategoriesRepositoryPort {
  constructor(
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectConnection()
    private readonly connection: Connection,
  ) {}

  async findAll(): Promise<CategorySummary[]> {
    const docs = await this.categoryModel.find().sort({ name: 1 }).lean().exec();
    return docs.map(toCategory);
  }

  async create(input: CreateCategoryInput): Promise<CategorySummary> {
    const parent = input.parentId
      ? await this.categoryModel.findById(input.parentId).lean().exec()
      : null;
    if (input.parentId && !parent) throw new NotFoundException('Không tìm thấy danh mục cha');
    const ancestors = parent
      ? [...(parent.ancestors ?? []), { id: String(parent._id), slug: parent.slug, name: parent.name }]
      : [];
    try {
      const category = await this.categoryModel.create({ ...input, ancestors });
      return toCategory(category.toObject());
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ConflictException('Slug danh mục đã tồn tại');
      }
      throw error;
    }
  }

  async updateTemplate(slug: string, attributeTemplate: CategorySummary['attributeTemplate']) {
    const result = await this.categoryModel.findOneAndUpdate(
      { slug }, { $set: { attributeTemplate } }, { new: true },
    ).lean().exec();
    if (!result) throw new NotFoundException('Không tìm thấy danh mục');
    return toCategory(result);
  }

  async updateBySlug(slug: string, input: z.infer<typeof UpdateCategoryInputSchema>): Promise<CategorySummary> {
    const existing = await this.categoryModel.findOne({ slug }).lean().exec();
    if (!existing) throw new NotFoundException('Không tìm thấy danh mục');
    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.description !== undefined) updates.description = input.description;
    if (input.accentToken !== undefined) updates.accentToken = input.accentToken;
    if (input.parentId !== undefined) {
      if (input.parentId === String(existing._id)) {
        throw new BadRequestException('Danh mục không thể là danh mục cha của chính nó');
      }
      if (input.parentId) {
        const parent = await this.categoryModel.findById(input.parentId).lean().exec();
        if (!parent) throw new NotFoundException('Không tìm thấy danh mục cha');
        updates.parentId = input.parentId;
        updates.ancestors = [...(parent.ancestors ?? []), { id: String(parent._id), slug: parent.slug, name: parent.name }];
      } else {
        updates.parentId = null;
        updates.ancestors = [];
      }
    }
    const result = await this.categoryModel.findOneAndUpdate(
      { slug }, { $set: updates }, { new: true },
    ).lean().exec();
    if (!result) throw new NotFoundException('Không tìm thấy danh mục');
    return toCategory(result);
  }

  async deleteBySlug(slug: string): Promise<{ deleted: boolean }> {
    const productCount = await this.connection.collection('san_pham').countDocuments({ categorySlug: slug });
    if (productCount > 0) {
      throw new ConflictException(`Không thể xóa danh mục đang có ${productCount} sản phẩm`);
    }
    const res = await this.categoryModel.findOneAndDelete({ slug }).exec();
    if (!res) throw new NotFoundException('Không tìm thấy danh mục');
    return { deleted: true };
  }
}

@Controller('categories')
export class CategoriesController {
  constructor(
    @Inject(CATEGORIES_REPOSITORY)
    private readonly repository: CategoriesRepositoryPort,
    @Inject(MongooseCategoriesRepository)
    private readonly writes: MongooseCategoriesRepository,
    @Inject(AuthService)
    private readonly auth: AuthService,
  ) {}

  @Get()
  async listCategories(): Promise<{ items: CategorySummary[] }> {
    const items = await this.repository.findAll();
    return { items };
  }

  @Post()
  async createCategory(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    const parsed = CreateCategoryInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues);
    return this.writes.create(parsed.data);
  }

  @Patch(':slug')
  async updateCategory(
    @Param('slug') slug: string,
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    const parsed = UpdateCategoryInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues);
    return this.writes.updateBySlug(slug, parsed.data);
  }

  @Patch(':slug/template')
  async updateTemplate(
    @Param('slug') slug: string,
    @Body() body: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    const parsed = CategoryTemplateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues);
    return this.writes.updateTemplate(slug, parsed.data);
  }

  @Delete(':slug')
  async deleteCategory(
    @Param('slug') slug: string,
    @Headers('authorization') authorization?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    return this.writes.deleteBySlug(slug);
  }
}

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: Category.name, schema: CategorySchema }])],
  controllers: [CategoriesController],
  providers: [
    MongooseCategoriesRepository,
    {
      provide: CATEGORIES_REPOSITORY,
      useExisting: MongooseCategoriesRepository,
    },
  ],
  exports: [MongooseModule, CATEGORIES_REPOSITORY],
})
export class CategoriesModule {}
