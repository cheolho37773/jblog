import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

// 공개 조회 쿼리. 정해진 값이 아니면 필터를 쓰지 않거나 빈 결과로 답하므로(§5.1-e) 형식 오류로 400을 내지 않는다.
export class PublicTechStacksQueryDto {
  @ApiPropertyOptional({
    description: '"true"면 홈의 EXPERIENCE WITH에 노출하는 기술만. 그 밖의 값은 필터 없음',
  })
  @IsOptional()
  @IsString()
  home?: string;
}

export class PublicProjectsQueryDto {
  @ApiPropertyOptional({
    description: '"true"면 Home 노출(Featured) 프로젝트만. 그 밖의 값은 필터 없음',
  })
  @IsOptional()
  @IsString()
  featured?: string;

  @ApiPropertyOptional({
    description: '기술스택 slug. 이 기술을 쓰는 프로젝트만. 형식에 맞지 않거나 없는 slug면 빈 배열',
  })
  @IsOptional()
  @IsString()
  tech?: string;
}
