import type { CSSProperties } from 'react';
import { PORTFOLIO_SECTION_CLASS } from '@/components/layout/portfolio-section-class';
import type { components } from '@/generated/api-types';
import { cn } from '@/lib/cn';
import { findTechIcon, type TechIcon } from '@/lib/tech-icons/tech-icon';

type TechStackDto = components['schemas']['TechStackDto'];

const LOGO_VIEW_BOX = '0 0 24 24';
const HOVER_COLOR_VARIABLE = '--tech-hover-color';

function Logo({ name, icon }: { name: string; icon: TechIcon }) {
  // 원색은 라이브러리 값을 CSS 변수로 넘긴다. 코드에 색을 적지 않고, 대비가 모자란 색은 아예 넘기지 않는다 (UI §6.2)
  const style = icon.hoverColor
    ? ({ [HOVER_COLOR_VARIABLE]: icon.hoverColor } as CSSProperties)
    : undefined;
  return (
    <svg
      role="img"
      aria-label={name}
      viewBox={LOGO_VIEW_BOX}
      fill="currentColor"
      style={style}
      className={cn(
        'text-muted size-10.5 transition-colors',
        // Tailwind가 클래스를 찾을 수 있게 변수 이름까지 그대로 적는다
        icon.hoverColor ? 'hover:text-(color:--tech-hover-color)' : 'hover:text-strong',
      )}
    >
      <title>{name}</title>
      <path d={icon.path} />
    </svg>
  );
}

function TechItem({ item }: { item: TechStackDto }) {
  const icon = findTechIcon(item.iconKey);
  // 아이콘 키에 맞는 로고가 없으면 이름을 글자로 보여 준다 (UI §6.2)
  if (!icon) return <span className="text-h4 text-muted">{item.name}</span>;
  return <Logo name={item.name} icon={icon} />;
}

/** Home 기술 로고 행 (UI §6.2). 기술이 없으면 그리지 않는다. */
export function TechLogoRow({ items }: { items: TechStackDto[] }) {
  if (items.length === 0) return null;
  return (
    <section className={PORTFOLIO_SECTION_CLASS}>
      <h2 className="text-eyebrow font-display text-body text-center uppercase">Experience with</h2>
      <ul
        aria-label="기술 스택"
        className="mt-12 flex flex-wrap items-center justify-center gap-6 tablet:gap-15"
      >
        {items.map((item) => (
          <li key={item.slug} className="flex items-center">
            <TechItem item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}
