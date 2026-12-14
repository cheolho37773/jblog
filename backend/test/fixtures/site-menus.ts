// M3-19 공개 메뉴 테스트 공용 도구. `SiteMenu` 는 구현 전에는 Prisma 타입에 없으므로 표를 원시 SQL 로 다룬다
// (타입 검사가 깨지지 않게). 구현 전에는 `site_menus` 표가 없어 이 SQL 이 실패한다 — 의도한 실패 이유다.
import type { PrismaClient } from '../../src/generated/prisma/client';

export const PUBLIC_MENUS_PATH = '/api/site-menus';
export const ADMIN_MENUS_PATH = '/api/admin/site-menus';
export const adminMenuPath = (key: string): string => `${ADMIN_MENUS_PATH}/${key}`;

/** M3-19b 규약 1·3: 조회가 항상 이 순서로 돌려주는 다섯 key(HOME 이 맨 앞). */
export const MENU_KEYS = ['HOME', 'BLOG', 'PROJECTS', 'ABOUT', 'CONTACT'] as const;
export type MenuKey = (typeof MENU_KEYS)[number];

export const SITE_MENU_KEYS_SORTED = ['isActive', 'key'];
export const REASON_SITE_MENU_CHANGED = 'site_menu_changed';
export const SITE_MENUS_TAG = 'site-menus';
export const SITE_MENU_CHANGED_EVENT = {
  tags: [SITE_MENUS_TAG],
  reason: REASON_SITE_MENU_CHANGED,
  status: 'PENDING',
};

export interface SiteMenuBody {
  key: string;
  isActive: boolean;
}

export const allActive = (): SiteMenuBody[] => MENU_KEYS.map((key) => ({ key, isActive: true }));

/** 지정한 key 만 비활성인 기대 목록. */
export const withInactive = (...inactive: MenuKey[]): SiteMenuBody[] =>
  MENU_KEYS.map((key) => ({ key, isActive: !inactive.includes(key) }));

export async function insertMenu(
  prisma: PrismaClient,
  key: MenuKey,
  isActive: boolean,
): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO site_menus ("key", is_active) VALUES (${key}::site_menu_key, ${isActive})
    ON CONFLICT ("key") DO UPDATE SET is_active = EXCLUDED.is_active`;
}

export async function deleteMenu(prisma: PrismaClient, key: MenuKey): Promise<void> {
  await prisma.$executeRaw`DELETE FROM site_menus WHERE "key" = ${key}::site_menu_key`;
}

export async function clearMenus(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`DELETE FROM site_menus`;
}

/** 행이 없으면 null. */
export async function storedMenu(prisma: PrismaClient, key: MenuKey): Promise<boolean | null> {
  const rows = await prisma.$queryRaw<{ is_active: boolean }[]>`
    SELECT is_active FROM site_menus WHERE "key" = ${key}::site_menu_key`;
  return rows[0]?.is_active ?? null;
}

export async function menuRowCount(prisma: PrismaClient): Promise<number> {
  const rows = await prisma.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total FROM site_menus`;
  return rows[0]?.total ?? 0;
}
