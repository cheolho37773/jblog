import Link from 'next/link';
import { Fragment } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { PORTFOLIO_SECTION_CLASS } from '@/components/layout/portfolio-section-class';
import type { components } from '@/generated/api-types';
import { cn } from '@/lib/cn';
import { parseHeadline } from '../lib/headline';

type ProfileDto = components['schemas']['ProfileDto'];

type ProfileHeroProps = {
  profile: ProfileDto;
  /** Featured Projects를 그리면 `#projects`, 아니면 `/projects` (UI §6.1) */
  projectsHref: string;
};

const AVATAR_SIZE = 184;
/** Hero CTA는 원본 높이 64px를 쓴다. 다른 화면의 pill 버튼은 52px다 (UI §6.1). */
const CTA_HEIGHT_CLASS = 'h-16';

// 보조 링크는 글자 높이(24px)를 그대로 두고, 눌리는 영역만 위아래로 넓혀 터치 높이 44px를 맞춘다 (UI §4.2)
const SUB_LINK_CLASS =
  "text-b4 text-muted hover:text-primary-text relative after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-['']";

function Headline({ headline }: { headline: string }) {
  const lines = parseHeadline(headline);
  return (
    <h1 className="text-display-hero font-display text-strong mt-10 text-center break-keep wrap-anywhere">
      {lines.map((parts, lineIndex) => (
        // 줄 순서는 바뀌지 않는 정적 목록이라 index 키로 충분하다
        <span key={lineIndex} className="block">
          {parts.map((part, partIndex) =>
            part.isEmphasis ? (
              <span key={partIndex} className="text-gradient-primary">
                {part.text}
              </span>
            ) : (
              <Fragment key={partIndex}>{part.text}</Fragment>
            ),
          )}
        </span>
      ))}
    </h1>
  );
}

function SubLinks({ resumeUrl }: { resumeUrl: string | null }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3">
      {resumeUrl && (
        <>
          <a href={resumeUrl} target="_blank" rel="noopener noreferrer" className={SUB_LINK_CLASS}>
            이력서 다운로드
          </a>
          <span aria-hidden="true" className="text-b4 text-muted">
            ·
          </span>
        </>
      )}
      <Link href="/about#contact" className={SUB_LINK_CLASS}>
        연락하기
      </Link>
    </div>
  );
}

/** Home 프로필 Hero (UI §6.1). 헤드라인이 페이지의 h1이다. */
export function ProfileHero({ profile, projectsHref }: ProfileHeroProps) {
  return (
    <div className={cn(PORTFOLIO_SECTION_CLASS, 'flex flex-col items-center')}>
      {/* 200px 그라디언트 원 안에 184px 아바타를 두어 그라디언트가 8px 테두리로 보인다 */}
      <div className="flex size-50 items-center justify-center rounded-full bg-(image:--gradient-primary)">
        <Avatar src={profile.avatarUrl ?? undefined} alt={profile.name} size={AVATAR_SIZE} />
      </div>
      <Headline headline={profile.headline} />
      <p className="text-intro font-display text-body mt-10 max-w-170 text-center wrap-anywhere whitespace-pre-line">
        {profile.intro}
      </p>
      <div className="mt-13.5 flex flex-wrap justify-center gap-4">
        <Button asChild variant="pillSolid" className={CTA_HEIGHT_CLASS}>
          <Link href={projectsHref}>프로젝트 보기</Link>
        </Button>
        <Button asChild variant="pillOutline" className={CTA_HEIGHT_CLASS}>
          <Link href="/blog">기술 글 읽기</Link>
        </Button>
      </div>
      <SubLinks resumeUrl={profile.resumeUrl} />
    </div>
  );
}
