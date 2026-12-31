import type { PublicTheme } from '../lib/site-settings-api';

type PaletteTheme = 'light' | 'dark';

/**
 * 한쪽 색으로 고정한 작은 화면. data-theme으로 토큰을 그 테마 값으로 바꿔
 * 관리자 화면의 Light·Dark와 상관없이 늘 자기 색으로 보인다(hex 없이 토큰만 쓴다).
 */
function MiniScreen({
  theme,
  className,
  testId,
}: {
  theme: PaletteTheme;
  className: string;
  testId?: string;
}) {
  return (
    <div
      data-theme={theme}
      data-testid={testId}
      aria-hidden="true"
      className={`bg-surface flex flex-col justify-center gap-1.5 p-2 ${className}`}
    >
      {/* 글 두 줄 */}
      <span className="bg-strong h-1.5 w-3/4 rounded-full" />
      <span className="bg-muted h-1.5 w-1/2 rounded-full" />
    </div>
  );
}

const FRAME_CLASS = 'border-border h-14 w-20 shrink-0 border @min-[420px]:h-16 @min-[420px]:w-full';

/** 테마 선택지의 그림. 기기 설정은 왼쪽 반이 라이트, 오른쪽 반이 다크다. */
export function ThemeThumbnail({ value }: { value: PublicTheme }) {
  if (value === 'SYSTEM') {
    return (
      <div
        data-testid="theme-thumbnail-system"
        aria-hidden="true"
        className={`${FRAME_CLASS} flex overflow-hidden rounded-md`}
      >
        <MiniScreen theme="light" className="w-1/2" />
        <MiniScreen theme="dark" className="w-1/2" />
      </div>
    );
  }
  const theme: PaletteTheme = value === 'DARK' ? 'dark' : 'light';
  return (
    <MiniScreen
      theme={theme}
      testId={`theme-thumbnail-${theme}`}
      className={`${FRAME_CLASS} rounded-md`}
    />
  );
}
