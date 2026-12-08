import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { SiteMenuKey } from '../../../generated/prisma/client';

// 공개 메뉴 key의 고정 순서(§5.1-c). Home도 켜고 끌 수 있어 맨 앞에 둔다.
export const SITE_MENU_ORDER: readonly SiteMenuKey[] = [
  SiteMenuKey.HOME,
  SiteMenuKey.BLOG,
  SiteMenuKey.PROJECTS,
  SiteMenuKey.ABOUT,
  SiteMenuKey.CONTACT,
];

export class SiteMenuDto {
  @ApiProperty({ enum: SITE_MENU_ORDER })
  key!: SiteMenuKey;

  @ApiProperty({ description: 'false면 공개 Navbar·Footer에서 숨긴다(페이지는 그대로 열린다)' })
  isActive!: boolean;
}

export class UpdateSiteMenuDto {
  @ApiProperty({ type: Boolean, description: '필수 불리언. 문자열·숫자는 변환 없이 400' })
  @IsBoolean()
  isActive!: boolean;
}

export function isSiteMenuKey(value: string): value is SiteMenuKey {
  return (SITE_MENU_ORDER as readonly string[]).includes(value);
}
