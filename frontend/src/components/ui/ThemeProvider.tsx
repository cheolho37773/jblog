'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import type { ReactNode } from 'react';
import type { components } from '@/generated/api-types';

// 계층 규칙(개요 D26)상 components는 features를 import하지 못해 생성 타입에서 직접 가져온다.
type PublicTheme = components['schemas']['SiteSettingsDto']['publicTheme'];

// next-themes는 클라이언트 컴포넌트라 서버 레이아웃에서 쓰려고 한 겹 감싼다.
// next-themes는 provider를 겹치면 안쪽을 무시하므로 영역(공개·관리자)마다 하나씩만 둔다 (지시서 M4-T3 규약 1).

/** 관리자 화면 테마 저장 키. 공개 화면과 섞이지 않게 예전 키 `theme`과 다르게 둔다(프론트 §8). */
export const ADMIN_THEME_STORAGE = 'jblog-admin-theme';

// 공개 화면은 방문자 localStorage를 쓰지 않는다. next-themes는 저장 키를 항상 읽으므로
// 아무도 쓰지 않는 전용 키를 줘서 예전 키 `theme`·관리자 키에 남은 값이 결정에 끼지 않게 한다.
const PUBLIC_UNUSED_STORAGE = 'jblog-public-theme-unused';

const FORCED_THEME: Record<Exclude<PublicTheme, 'SYSTEM'>, 'light' | 'dark'> = {
  LIGHT: 'light',
  DARK: 'dark',
};

/**
 * 공개 화면 테마: 관리자가 정한 값을 따른다. 전환 UI와 setTheme 호출이 없다.
 * 서버 HTML에 next-themes의 동기 스크립트가 들어가 세 값 모두 첫 페인트 전에 data-theme이 정해진다(UI §8-2).
 * LIGHT·DARK는 forcedTheme으로 고정, SYSTEM은 prefers-color-scheme을 따르고 OS 설정 변화도 따른다.
 */
export function PublicThemeProvider({
  publicTheme,
  children,
}: {
  publicTheme: PublicTheme;
  children: ReactNode;
}) {
  return (
    <NextThemesProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      storageKey={PUBLIC_UNUSED_STORAGE}
      forcedTheme={publicTheme === 'SYSTEM' ? undefined : FORCED_THEME[publicTheme]}
    >
      {children}
    </NextThemesProvider>
  );
}

/** 관리자 화면 테마: 저장값 → prefers-color-scheme → Light. AdminShell의 전환 버튼이 바꾼다. */
export function AdminThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      storageKey={ADMIN_THEME_STORAGE}
    >
      {children}
    </NextThemesProvider>
  );
}
