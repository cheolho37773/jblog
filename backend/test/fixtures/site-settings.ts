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

/** M4-05a 계약: Home 포트폴리오 섹션 표시 스위치 셋(프로필 소개·기술 로고·대표 프로젝트). 처음 상태는 모두 꺼짐. */
export const HOME_SECTION_FIELDS = [
  'showHomeProfile',
  'showHomeTechStacks',
  'showHomeProjects',
] as const;
export type HomeSectionField = (typeof HOME_SECTION_FIELDS)[number];
export type HomeSections = Record<HomeSectionField, boolean>;
export const ALL_SECTIONS_OFF: HomeSections = {
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};
/** 원시 SQL 열 이름(계약). */
export const HOME_SECTION_COLUMNS: Record<HomeSectionField, string> = {
  showHomeProfile: 'show_home_profile',
  showHomeTechStacks: 'show_home_tech_stacks',
  showHomeProjects: 'show_home_projects',
};

/** M4-05a 규약: 응답은 네 필드뿐이다(id·updatedAt 노출 없음). */
export const SITE_SETTINGS_KEYS_SORTED = [
  'publicTheme',
  'showHomeProfile',
  'showHomeProjects',
  'showHomeTechStacks',
];
export const REASON_SITE_SETTINGS_CHANGED = 'site_settings_changed';
export const SITE_SETTINGS_TAG = 'site-settings';
export const SITE_SETTINGS_CHANGED_EVENT = {
  tags: [SITE_SETTINGS_TAG],
  reason: REASON_SITE_SETTINGS_CHANGED,
  status: 'PENDING',
};

/** 규약 3: 행은 항상 id = 1 하나뿐이다. */
export const SITE_SETTINGS_ROW_ID = 1;

/** 응답 기대값: 섹션 스위치를 안 주면 모두 꺼짐(초기값). */
export const settingsBody = (
  publicTheme: PublicTheme,
  sections: Partial<HomeSections> = {},
): { publicTheme: PublicTheme } & HomeSections => ({
  publicTheme,
  ...ALL_SECTIONS_OFF,
  ...sections,
});

/** `updated_at` 은 기본값이 없는 열(Prisma `@updatedAt`)이라 직접 넣는다. */
export async function insertSettings(prisma: PrismaClient, theme: PublicTheme): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO site_settings (id, public_theme, updated_at)
    VALUES (${SITE_SETTINGS_ROW_ID}, ${theme}::public_theme, now())
    ON CONFLICT (id) DO UPDATE SET public_theme = EXCLUDED.public_theme`;
}

/** 새 열까지 직접 심는다(열은 구현 전 Prisma 타입에 없어 원시 SQL). 열 이름은 HOME_SECTION_COLUMNS 의 고정 값이다. */
export async function insertSettingsWithSections(
  prisma: PrismaClient,
  theme: PublicTheme,
  sections: Partial<HomeSections>,
): Promise<void> {
  const full = { ...ALL_SECTIONS_OFF, ...sections };
  await prisma.$executeRaw`
    INSERT INTO site_settings (id, public_theme, show_home_profile, show_home_tech_stacks, show_home_projects, updated_at)
    VALUES (${SITE_SETTINGS_ROW_ID}, ${theme}::public_theme, ${full.showHomeProfile}, ${full.showHomeTechStacks}, ${full.showHomeProjects}, now())
    ON CONFLICT (id) DO UPDATE SET public_theme = EXCLUDED.public_theme,
      show_home_profile = EXCLUDED.show_home_profile,
      show_home_tech_stacks = EXCLUDED.show_home_tech_stacks,
      show_home_projects = EXCLUDED.show_home_projects`;
}

/** 행이 없으면 null. 세 스위치만. */
export async function storedSections(prisma: PrismaClient): Promise<HomeSections | null> {
  const rows = await prisma.$queryRaw<
    { show_home_profile: boolean; show_home_tech_stacks: boolean; show_home_projects: boolean }[]
  >`SELECT show_home_profile, show_home_tech_stacks, show_home_projects FROM site_settings WHERE id = ${SITE_SETTINGS_ROW_ID}`;
  const row = rows[0];
  if (!row) return null;
  return {
    showHomeProfile: row.show_home_profile,
    showHomeTechStacks: row.show_home_tech_stacks,
    showHomeProjects: row.show_home_projects,
  };
}

/** 같은 값 저장이 updatedAt 을 건드리지 않는지 보는 용도. 행이 없으면 null. */
export async function storedUpdatedAt(prisma: PrismaClient): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ updated_at: string }[]>`
    SELECT updated_at::text AS updated_at FROM site_settings WHERE id = ${SITE_SETTINGS_ROW_ID}`;
  return rows[0]?.updated_at ?? null;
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
