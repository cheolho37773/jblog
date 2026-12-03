import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminApi } from '../../common/http/admin-api.decorators';
import { AdminCategoriesService } from './admin-categories.service';
import { AdminCategoryDto } from './dto/admin-post-response.dto';

// 에디터의 카테고리 선택용 조회만 둔다. 생성·수정·삭제는 M4.
@ApiTags('admin-posts')
@AdminApi()
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: AdminCategoriesService) {}

  @Get()
  @ApiOperation({ summary: '카테고리 목록 (sortOrder 순)' })
  @ApiOkResponse({ type: [AdminCategoryDto] })
  list(): Promise<AdminCategoryDto[]> {
    return this.categories.list();
  }
}
