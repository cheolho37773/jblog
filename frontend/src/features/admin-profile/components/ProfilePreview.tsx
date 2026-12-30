import { Fragment, useId } from 'react';
import { AdminCard } from '@/components/admin/ui/AdminCard';
import { Avatar } from '@/components/ui/Avatar';
import { parseHeadline } from '@/lib/headline';
import { displayableMediaUrl } from '@/lib/media/media-url';
import { PREVIEW_EMPTY } from '../lib/profile-messages';

// Home 소개 영역 미리보기 (지시서 M4-U8b 규약 8~12). 공개 ProfileHero와 같은 내용·순서를 카드 크기로 줄여 그린다.
// 동작하지 않는 그림이라 링크·버튼·제목 대신 span으로만 그리고 inert로 포커스·클릭·스크린리더에서 뺀다.

/** Hero는 원 200 · 아바타 184다. 카드에 맞게 줄여 원 122 · 아바타 112. */
const AVATAR_SIZE = 112;
/** 채운 버튼에도 같은 색 테두리를 둬 두 버튼의 높이와 글자 줄을 맞춘다. */
const PILL_CLASS = 'text-b5-medium border-strong rounded-full border-2 px-4 py-2';

type ProfilePreviewProps = {
  /** 모두 폼에 적힌 문자열 그대로. 앞뒤 공백은 여기서 뺀다(저장되는 값과 같게). */
  name: string;
  headline: string;
  intro: string;
  avatarUrl: string;
  resumeUrl: string;
};

function Headline({ headline }: { headline: string }) {
  const lines = parseHeadline(headline);
  if (lines.length === 0) {
    return <span className="text-b5 text-muted block">{PREVIEW_EMPTY.headline}</span>;
  }
  return (
    <span className="text-admin-title font-display text-strong block text-center break-keep wrap-anywhere">
      {lines.map((parts, lineIndex) => (
        // 줄 순서는 입력이 바뀔 때마다 새로 계산되는 목록이라 index 키로 충분하다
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
    </span>
  );
}

function Intro({ intro }: { intro: string }) {
  if (intro === '') return <span className="text-b5 text-muted block">{PREVIEW_EMPTY.intro}</span>;
  return (
    <span className="text-b4 font-display text-body block text-center wrap-anywhere whitespace-pre-line">
      {intro}
    </span>
  );
}

export function ProfilePreview({
  name,
  headline,
  intro,
  avatarUrl,
  resumeUrl,
}: ProfilePreviewProps) {
  const titleId = useId();
  const trimmedName = name.trim();
  const hasResume = displayableMediaUrl(resumeUrl) !== null;

  return (
    <AdminCard aria-labelledby={titleId} className="tablet:p-5 flex flex-col gap-4">
      <h2 id={titleId} className="text-b4-medium text-strong">
        Home 소개 영역 미리보기
      </h2>
      <div data-testid="profile-preview" inert className="flex min-w-0 flex-col items-center gap-4">
        {/* 그라디언트 원 안에 아바타를 두어 그라디언트가 테두리로 보인다 (공개 Hero와 같은 구성) */}
        <span className="flex size-30.5 items-center justify-center rounded-full bg-(image:--gradient-primary)">
          <Avatar
            src={displayableMediaUrl(avatarUrl) ?? undefined}
            alt={trimmedName}
            size={AVATAR_SIZE}
          />
        </span>
        <Headline headline={headline.trim()} />
        <Intro intro={intro.trim()} />
        <span className="flex flex-wrap justify-center gap-3">
          <span className={`${PILL_CLASS} bg-strong text-bg`}>프로젝트 보기</span>
          <span className={`${PILL_CLASS} text-strong`}>기술 글 읽기</span>
        </span>
        <span className="text-b5 text-muted flex flex-wrap items-center justify-center gap-x-3">
          {hasResume && (
            <>
              <span>이력서 다운로드</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>연락하기</span>
        </span>
      </div>
    </AdminCard>
  );
}
