import { ApiProperty } from '@nestjs/swagger';
import { ErrorResponseDto } from '../../../common/errors/error-response.dto';
import {
  AdminExperienceDto,
  AdminProjectListItemDto,
  AdminTechStackDto,
} from './portfolio-response.dto';

// *_ORDER_OUTDATED 의 409 본문. 그사이 생성·삭제가 있었으므로 현재 관리자 목록을 준다.
export class ProjectOrderOutdatedErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: [AdminProjectListItemDto] })
  items!: AdminProjectListItemDto[];
}

export class ExperienceOrderOutdatedErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: [AdminExperienceDto] })
  items!: AdminExperienceDto[];
}

export class TechStackOrderOutdatedErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: [AdminTechStackDto] })
  items!: AdminTechStackDto[];
}
