import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import type { components } from '@/generated/api-types';
import { cn } from '@/lib/cn';
import { describeSocialLink } from '../lib/social-link';

type SocialLinkDto = components['schemas']['SocialLinkDto'];

type SocialLinksProps = {
  links: SocialLinkDto[];
  /** button: 작성자 소개의 아이콘 버튼(16), plain: 연락처의 아이콘만(24) */
  variant: 'button' | 'plain';
};

const BUTTON_ICON_SIZE = 16;
const PLAIN_ICON_SIZE = 24;

// 아이콘 24 둘레 10씩 눌리는 영역을 넓혀 터치 높이 44를 맞춘다(UI §4.2). 가로는 간격 24 안에 들어와 이웃과 겹치지 않는다.
const PLAIN_LINK_CLASS =
  "text-body hover:text-primary-text relative inline-flex after:absolute after:-inset-2.5 after:content-['']";

function SocialLink({
  link,
  variant,
}: {
  link: SocialLinkDto;
  variant: SocialLinksProps['variant'];
}) {
  const { label, icon } = describeSocialLink(link.type);
  const isButton = variant === 'button';
  const anchor = (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} (새 탭)`}
      className={isButton ? undefined : PLAIN_LINK_CLASS}
    >
      <Icon name={icon} size={isButton ? BUTTON_ICON_SIZE : PLAIN_ICON_SIZE} />
    </a>
  );
  return isButton ? (
    <Button asChild variant="icon">
      {anchor}
    </Button>
  ) : (
    anchor
  );
}

/** 소셜 링크 묶음. API 순서 그대로 그리고, 링크가 없으면 줄 전체를 그리지 않는다. */
export function SocialLinks({ links, variant }: SocialLinksProps) {
  if (links.length === 0) return null;
  return (
    <ul
      aria-label="소셜 링크"
      className={cn('flex flex-wrap items-center', variant === 'button' ? 'gap-2' : 'gap-6')}
    >
      {links.map((link) => (
        <li key={link.type} className="flex">
          <SocialLink link={link} variant={variant} />
        </li>
      ))}
    </ul>
  );
}
