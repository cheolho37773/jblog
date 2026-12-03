import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AdminCategoryDto } from './dto/admin-post-response.dto';

// sortOrder가 같은 카테고리도 항상 같은 순서로 나오도록 id를 보조 정렬 키로 둔다.
const CATEGORY_ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }] as const;

@Injectable()
export class AdminCategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  list(): Promise<AdminCategoryDto[]> {
    return this.prisma.category.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: [...CATEGORY_ORDER],
    });
  }
}
