import type { components } from '@/generated/api-types';

export type PublicTheme = components['schemas']['SiteSettingsDto']['publicTheme'];

/** 설정이 없거나 읽지 못했을 때의 공개 테마: 방문자 기기 설정을 따른다. */
export const DEFAULT_PUBLIC_THEME: PublicTheme = 'SYSTEM';

const PUBLIC_THEMES: readonly PublicTheme[] = ['LIGHT', 'DARK', 'SYSTEM'];

/** 알 수 없는 값은 기기 설정으로 본다(응답이 이상해도 화면은 정상으로 그린다). */
export function toPublicTheme(value: unknown): PublicTheme {
  return PUBLIC_THEMES.find((theme) => theme === value) ?? DEFAULT_PUBLIC_THEME;
}
