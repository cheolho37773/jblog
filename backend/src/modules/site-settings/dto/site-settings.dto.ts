import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, ValidateIf } from 'class-validator';
import { PublicTheme } from '../../../generated/prisma/client';

// OpenAPI에 인라인 enum으로 나가게 값 목록을 따로 둔다(생성 타입이 문자열 합집합이 된다).
export const PUBLIC_THEMES: readonly PublicTheme[] = [
  PublicTheme.LIGHT,
  PublicTheme.DARK,
  PublicTheme.SYSTEM,
];

export class SiteSettingsDto {
  @ApiProperty({ enum: PUBLIC_THEMES, description: '공개 화면 테마. 설정이 없으면 SYSTEM' })
  publicTheme!: PublicTheme;

  @ApiProperty({ description: 'Home 프로필 소개 섹션 표시. 설정이 없으면 false' })
  showHomeProfile!: boolean;

  @ApiProperty({ description: 'Home 기술 로고 섹션 표시. 설정이 없으면 false' })
  showHomeTechStacks!: boolean;

  @ApiProperty({ description: 'Home 대표 프로젝트 섹션 표시. 설정이 없으면 false' })
  showHomeProjects!: boolean;
}

// 생략(undefined)은 "바꾸지 않음"이고, null은 값으로 보고 검증에서 거른다.
const isSent = (_object: object, value: unknown): boolean => value !== undefined;

export class UpdateSiteSettingsDto {
  @ApiPropertyOptional({
    enum: PUBLIC_THEMES,
    description: '대소문자까지 정확히 일치해야 하며 변환하지 않는다. 생략하면 바꾸지 않는다',
  })
  @ValidateIf(isSent)
  @IsIn(PUBLIC_THEMES)
  publicTheme?: PublicTheme;

  @ApiPropertyOptional({
    description: 'Home 프로필 소개 섹션 표시. 불리언만 받고 변환하지 않는다',
  })
  @ValidateIf(isSent)
  @IsBoolean()
  showHomeProfile?: boolean;

  @ApiPropertyOptional({
    description: 'Home 기술 로고 섹션 표시. 불리언만 받고 변환하지 않는다',
  })
  @ValidateIf(isSent)
  @IsBoolean()
  showHomeTechStacks?: boolean;

  @ApiPropertyOptional({
    description: 'Home 대표 프로젝트 섹션 표시. 불리언만 받고 변환하지 않는다',
  })
  @ValidateIf(isSent)
  @IsBoolean()
  showHomeProjects?: boolean;
}
