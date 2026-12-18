import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { StudioProjectSchema, UpdateStudioProjectSchema, type StudioProject } from '@handmade/shared-types';
import type { Model } from 'mongoose';
import { StudioProjectRecord, type StudioProjectDocument } from './studio-project.schema.js';

const DEFAULT_PROJECTS: StudioProject[] = [
  { id: 'scarf', name: 'Khăn choàng len Đà Lạt', tagline: 'Mềm mịn, giữ ấm cổ, dễ móc sọc màu Pastel',
    baseSkeins: { S: 3, M: 4, L: 6 }, yarnWeightGrams: 125, maxColors: 4, recommendedHookMm: 'Kim móc 4.0mm',
    estimatedHours: { S: '4 – 5 giờ', M: '6 – 7 giờ', L: '8 – 10 giờ' }, active: true, sortOrder: 0 },
  { id: 'daisy-bag', name: 'Túi tote hoa cúc móc tay', tagline: 'Đứng phom chắc chắn, phối 2–3 màu nổi bật',
    baseSkeins: { S: 2, M: 3, L: 4 }, yarnWeightGrams: 125, maxColors: 4, recommendedHookMm: 'Kim móc 3.5mm',
    estimatedHours: { S: '5 – 6 giờ', M: '7 – 8 giờ', L: '9 – 11 giờ' }, active: true, sortOrder: 1 },
  { id: 'cardigan', name: 'Áo khoác Cardigan len mềm', tagline: 'Cần đồng bộ mã lô nhuộm (Dye Lot) tuyệt đối',
    baseSkeins: { S: 6, M: 8, L: 10 }, yarnWeightGrams: 125, maxColors: 4, recommendedHookMm: 'Kim móc 4.5mm – 5.0mm',
    estimatedHours: { S: '18 – 22 giờ', M: '24 – 28 giờ', L: '30 – 36 giờ' }, active: true, sortOrder: 2 },
  { id: 'amigurumi', name: 'Thú bông Amigurumi tặng bé', tagline: 'Sợi Milk Cotton an toàn, phối màu thân & phụ kiện',
    baseSkeins: { S: 2, M: 3, L: 4 }, yarnWeightGrams: 125, maxColors: 4, recommendedHookMm: 'Kim móc 2.5mm – 3.0mm',
    estimatedHours: { S: '3 – 4 giờ', M: '5 – 6 giờ', L: '7 – 8 giờ' }, active: true, sortOrder: 3 },
];

function toProject(doc: StudioProjectRecord): StudioProject {
  return {
    id: doc.slug, name: doc.name, tagline: doc.tagline, baseSkeins: doc.baseSkeins,
    yarnWeightGrams: doc.yarnWeightGrams, maxColors: doc.maxColors,
    recommendedHookMm: doc.recommendedHookMm, recommendedToolSlug: doc.recommendedToolSlug,
    estimatedHours: doc.estimatedHours, active: doc.active, sortOrder: doc.sortOrder,
  };
}

@Injectable()
export class StudioProjectsService implements OnModuleInit {
  constructor(@InjectModel(StudioProjectRecord.name) private readonly projects: Model<StudioProjectDocument>) {}

  async onModuleInit() {
    for (const project of DEFAULT_PROJECTS) {
      const { id, ...fields } = project;
      await this.projects.updateOne({ slug: id }, { $setOnInsert: { slug: id, ...fields } }, { upsert: true }).exec();
    }
  }

  async list(includeInactive = false): Promise<{ items: StudioProject[] }> {
    const docs = await this.projects.find(includeInactive ? {} : { active: true })
      .sort({ sortOrder: 1, slug: 1 }).lean().exec();
    return { items: docs.map((doc) => toProject(doc)) };
  }

  async create(raw: unknown): Promise<StudioProject> {
    const parsed = StudioProjectSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Mẫu phối len không hợp lệ');
    const { id, ...fields } = parsed.data;
    try {
      const created = await this.projects.create({ slug: id, ...fields });
      return toProject(created);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ConflictException('Mã mẫu đã tồn tại');
      }
      throw error;
    }
  }

  async update(id: string, raw: unknown): Promise<StudioProject> {
    const parsed = UpdateStudioProjectSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Thông tin cập nhật không hợp lệ');
    const updated = await this.projects.findOneAndUpdate({ slug: id }, { $set: parsed.data }, { new: true }).lean().exec();
    if (!updated) throw new NotFoundException('Không tìm thấy mẫu phối len');
    return toProject(updated);
  }
}
