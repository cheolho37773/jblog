import { ApiPropertyOptional } from '@nestjs/swagger';
import { TechStackScope } from '../../../generated/prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString } from 'class-validator';

// 같은 키를 반복한 쿼리(?tech=a&tech=b)는 배열로 들어온다. 계약의 대체 동작("그 밖의 값")으로 처리하려고 정규화한다.
// home·featured: 배열이면 "true"가 아닌 값이므로 필터 없음(undefined). tech: 배열이면 형식 불일치라 빈 배열이 되도록
// 어떤 slug도 아닌 빈 문자열로 바꾼다. 어느 쪽도 400을 내지 않는다.
export const NO_MATCH_TECH_FILTER = '';
const arrayToUndefined = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value) ? undefined : value;
const arrayToNoMatch = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value) ? NO_MATCH_TECH_FILTER : value;

// 공개 조회 쿼리. 정해진 값이 아니면 필터를 쓰지 않거나 빈 결과로 답하므로(§5.1-e) 형식 오류로 400을 내지 않는다.
export class PublicTechStacksQueryDto {
  @ApiPropertyOptional({
    description: '"true"면 홈의 EXPERIENCE WITH에 노출하는 기술만. 그 밖의 값은 필터 없음',
  })
  @IsOptional()
  @Transform(arrayToUndefined)
  @IsString()
  home?: string;

  @ApiPropertyOptional({
    description:
      '"PROJECT"면 프로젝트용 기술 목록. 그 밖의 값·생략은 About 목록(400을 내지 않는다)',
  })
  @IsOptional()
  @Transform(arrayToUndefined)
  @IsString()
  scope?: string;
}

// 관리자 목록 쿼리. 공개 조회와 달리 모르는 값은 400이다. 생략하면 ABOUT.
export class AdminTechStacksQueryDto {
  @ApiPropertyOptional({ enum: TechStackScope })
  @IsOptional()
  @IsEnum(TechStackScope)
  scope?: TechStackScope;
}

export class PublicProjectsQueryDto {
  @ApiPropertyOptional({
    description: '"true"면 Home 노출(Featured) 프로젝트만. 그 밖의 값은 필터 없음',
  })
  @IsOptional()
  @Transform(arrayToUndefined)
  @IsString()
  featured?: string;

  @ApiPropertyOptional({
    description: '기술스택 slug. 이 기술을 쓰는 프로젝트만. 형식에 맞지 않거나 없는 slug면 빈 배열',
  })
  @IsOptional()
  @Transform(arrayToNoMatch)
  @IsString()
  tech?: string;
}
