import { cn } from '@/lib/cn';

/**
 * 로고 마크("코드 커서"): 둥근 사각형 안의 글자 j와 깜박이는 커서.
 * 장식이라 aria-hidden이고, 이름은 Logo 링크의 aria-label이 맡는다.
 * 자식 순서(바탕 → j → 점 → 커서)는 E2E가 rect의 첫·마지막으로 색을 읽으므로 바꾸지 않는다.
 *
 * Dark는 바탕이 배경과 비슷해 윤곽이 사라지므로 1.5px 테두리를 더한다.
 * 테두리를 viewBox 밖으로 잘라 내는 방식은 둥근 모서리에서 획이 다 보여 굵기가 달라지므로,
 * 바탕 사각형을 획 절반(0.75)만큼 안쪽에 그리고 획까지 합친 바깥 모양이 32×32·반지름 8이 되게 한다.
 * Light는 획을 바탕과 같은 색으로 칠해 테두리가 보이지 않는다.
 */
const BORDER_WIDTH = 1.5;
const BORDER_INSET = BORDER_WIDTH / 2;
const OUTER_SIZE = 32;
const OUTER_RADIUS = 8;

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
        x={BORDER_INSET}
        y={BORDER_INSET}
        width={OUTER_SIZE - BORDER_WIDTH}
        height={OUTER_SIZE - BORDER_WIDTH}
        rx={OUTER_RADIUS - BORDER_INSET}
        strokeWidth={BORDER_WIDTH}
        className="fill-strong stroke-strong dark:fill-surface-2 dark:stroke-border-strong"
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
