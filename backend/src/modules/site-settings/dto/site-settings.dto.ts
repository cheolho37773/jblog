import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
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
}

export class UpdateSiteSettingsDto {
  @ApiProperty({
    enum: PUBLIC_THEMES,
    description: '필수. 대소문자까지 정확히 일치해야 하며 변환하지 않는다',
  })
  @IsIn(PUBLIC_THEMES)
  publicTheme!: PublicTheme;
}
