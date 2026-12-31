import { PORTFOLIO_SECTION_CLASS } from '@/components/layout/portfolio-section-class';
import type { components } from '@/generated/api-types';
import { formatPeriod } from '@/lib/format-period';

type ExperienceDto = components['schemas']['ExperienceDto'];

const LOGO_SIZE_CLASS = 'size-6';

function ExperienceItem({ item }: { item: ExperienceDto }) {
  const period = formatPeriod(item.startedOn, item.endedOn);
  return (
    <li>
      {/* 768 이상은 기간을 오른쪽 끝, 미만은 제목 아래(간격 4)에 둔다 (UI §6.4) */}
      <div className="flex flex-col gap-1 tablet:flex-row tablet:items-start tablet:justify-between tablet:gap-4">
        <div className="flex min-w-0 items-start gap-3">
          {item.logoUrl && (
            // 로고는 장식이라 alt를 비운다. /uploads 이미지는 최적화 대상이 아니라 일반 img다 (프론트엔드 §5.3)
            // 로고는 한 줄 높이(28)의 가운데에 오도록 2px 내린다
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.logoUrl}
              alt=""
              draggable={false}
              className={`${LOGO_SIZE_CLASS} mt-0.5 shrink-0 object-contain`}
            />
          )}
          <h3 className="text-exp-title font-display text-strong break-keep wrap-anywhere">
            {`${item.role} at ${item.company}`}
          </h3>
        </div>
        {/* 기간은 제목 첫 줄(28)의 가운데에 맞춘다: (28 - 20) / 2 = 4 */}
        {period && <span className="text-b5 text-muted shrink-0 tablet:pt-1">{period}</span>}
      </div>
      <p className="text-exp-body font-display text-muted mt-4 wrap-anywhere whitespace-pre-line">
        {item.description}
      </p>
    </li>
  );
}

/** About 경력 타임라인 (UI §6.4). 경력이 없으면 제목까지 그리지 않는다. 설명은 줄 수를 줄이지 않고 전부 보여 준다. */
export function ExperienceSection({ items }: { items: ExperienceDto[] }) {
  if (items.length === 0) return null;
  return (
    <section className={PORTFOLIO_SECTION_CLASS}>
      <h2 className="text-display-section font-display text-gradient-blue text-center uppercase">
        Experience
      </h2>
      <ol aria-label="경력" className="mt-14 flex flex-col gap-12">
        {items.map((item) => (
          <ExperienceItem key={item.id} item={item} />
        ))}
      </ol>
    </section>
  );
}
