const LOGO_VIEW_BOX = '0 0 24 24';

/**
 * 기술 로고 24px. 색은 글자색(currentColor)을 따라 Light·Dark 모두 맞는다.
 * 이름은 항상 옆에 글자로 있으므로 보조기기에는 숨긴다.
 */
export function TechLogo({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" viewBox={LOGO_VIEW_BOX} fill="currentColor" className="size-6 shrink-0">
      <path d={path} />
    </svg>
  );
}
