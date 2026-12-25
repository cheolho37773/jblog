import { cn } from '@/lib/cn';

/**
 * 로고 마크("코드 커서"): 둥근 사각형 안의 글자 j와 깜박이는 커서.
 * 장식이라 aria-hidden이고, 이름은 Logo 링크의 aria-label이 맡는다.
 * 자식 순서(바탕 → j → 점 → 커서)는 E2E가 rect의 첫·마지막으로 색을 읽으므로 바꾸지 않는다.
 *
 * Dark는 바탕이 배경과 비슷해 윤곽이 사라지므로 테두리를 더한다. 테두리는 stroke로 그리고,
 * svg가 viewBox 밖을 자르므로 stroke 3은 안쪽 1.5px만 보인다(rect 크기를 줄이는 보정이 필요 없다).
 */
const DARK_BORDER_STROKE_WIDTH = 'dark:stroke-3';

export function LogoMark({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      data-testid="logo-mark"
      className={cn('shrink-0', className)}
    >
      <rect
        width="32"
        height="32"
        rx="8"
        className={cn(
          'fill-strong dark:fill-surface-2 dark:stroke-border-strong',
          DARK_BORDER_STROKE_WIDTH,
        )}
      />
      <path
        d="M18 12.5V21a4.5 4.5 0 0 1-4.5 4.5H12"
        strokeWidth="3.4"
        strokeLinecap="round"
        fill="none"
        className="stroke-on-primary"
      />
      <circle cx="18" cy="7.6" r="2.1" className="fill-on-primary" />
      <rect x="21" y="23.3" width="6.5" height="2.6" rx="1.3" className="fill-primary-text" />
    </svg>
  );
}
