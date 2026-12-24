// M4-T2 사이트 설정 테스트 공용 도구. `SiteSetting` 은 구현 전에는 Prisma 타입에 없으므로 표를 원시 SQL 로 다룬다
// (타입 검사가 깨지지 않게). 구현 전에는 `site_settings` 표가 없어 이 SQL 이 실패한다 — 의도한 실패 이유다.
import type { PrismaClient } from '../../src/generated/prisma/client';

export const PUBLIC_SETTINGS_PATH = '/api/site-settings';
export const ADMIN_SETTINGS_PATH = '/api/admin/site-settings';

/** M4-T2 규약 1: 공개 화면 테마 세 값(대문자 그대로). */
export const PUBLIC_THEMES = ['LIGHT', 'DARK', 'SYSTEM'] as const;
export type PublicTheme = (typeof PUBLIC_THEMES)[number];

/** 규약 3: 행이 없을 때 조회가 돌려주는 값. */
export const DEFAULT_PUBLIC_THEME: PublicTheme = 'SYSTEM';

/** 규약 4: 응답은 publicTheme 1필드뿐이다(id·updatedAt 노출 없음). */
export const SITE_SETTINGS_KEYS_SORTED = ['publicTheme'];
export const REASON_SITE_SETTINGS_CHANGED = 'site_settings_changed';
export const SITE_SETTINGS_TAG = 'site-settings';
export const SITE_SETTINGS_CHANGED_EVENT = {
  tags: [SITE_SETTINGS_TAG],
  reason: REASON_SITE_SETTINGS_CHANGED,
  status: 'PENDING',
};

/** 규약 3: 행은 항상 id = 1 하나뿐이다. */
export const SITE_SETTINGS_ROW_ID = 1;

export const settingsBody = (publicTheme: PublicTheme): { publicTheme: PublicTheme } => ({
  publicTheme,
});

/** `updated_at` 은 기본값이 없는 열(Prisma `@updatedAt`)이라 직접 넣는다. */
export async function insertSettings(prisma: PrismaClient, theme: PublicTheme): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO site_settings (id, public_theme, updated_at)
    VALUES (${SITE_SETTINGS_ROW_ID}, ${theme}::public_theme, now())
    ON CONFLICT (id) DO UPDATE SET public_theme = EXCLUDED.public_theme`;
}

export async function clearSettings(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`DELETE FROM site_settings`;
}

/** 행이 없으면 null. */
export async function storedTheme(prisma: PrismaClient): Promise<PublicTheme | null> {
  const rows = await prisma.$queryRaw<{ public_theme: PublicTheme }[]>`
    SELECT public_theme::text AS public_theme FROM site_settings WHERE id = ${SITE_SETTINGS_ROW_ID}`;
  return rows[0]?.public_theme ?? null;
}

export async function settingsRowCount(prisma: PrismaClient): Promise<number> {
  const rows = await prisma.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total FROM site_settings`;
  return rows[0]?.total ?? 0;
}
