import { Avatar } from '@/components/ui/Avatar';
import type { components } from '@/generated/api-types';
import { cn } from '@/lib/cn';
import { SocialLinks } from './SocialLinks';

type ProfileDto = components['schemas']['ProfileDto'];

type AuthorInfoBoxProps = {
  profile: Pick<ProfileDto, 'name' | 'title' | 'bio' | 'avatarUrl' | 'socialLinks'>;
  /** 페이지의 제목 단계에 맞춘다: /about은 h1, 글 하단은 h2 (규약 7) */
  nameAs?: 'h1' | 'h2';
  className?: string;
};

const AVATAR_SIZE = 64;

/**
 * 작성자 소개 (UI §6.6). 이름·직함·소개문은 복사 방지 그대로이고, 소셜 링크만 선택·복사할 수 있다(.allow-select).
 * 직함은 소개문 `p`와 구분되도록 `span`으로 둔다.
 */
export function AuthorInfoBox({ profile, nameAs: NameTag = 'h2', className }: AuthorInfoBoxProps) {
  return (
    <div
      data-testid="author-info"
      className={cn('bg-bg-subtle rounded-lg p-6 tablet:p-12', className)}
    >
      <div className="mx-auto flex max-w-167 flex-col items-center gap-6">
        <div className="flex max-w-full items-center gap-4">
          <Avatar src={profile.avatarUrl ?? undefined} alt={profile.name} size={AVATAR_SIZE} />
          <div className="min-w-0">
            <NameTag className="text-b2 text-strong break-keep wrap-anywhere">
              {profile.name}
            </NameTag>
            <span className="text-b5 text-muted block break-keep wrap-anywhere">
              {profile.title}
            </span>
          </div>
        </div>
        <p className="text-b3 text-body text-center break-keep wrap-anywhere whitespace-pre-line">
          {profile.bio}
        </p>
        {profile.socialLinks.length > 0 && (
          <div className="allow-select">
            <SocialLinks links={profile.socialLinks} variant="button" />
          </div>
        )}
      </div>
    </div>
  );
}
