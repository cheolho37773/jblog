import Link from 'next/link';
import type { ReactNode } from 'react';
import { CopyTextButton } from '@/components/protection/CopyTextButton';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { Container } from './Container';
import { Logo } from './Logo';
import { MENUS, RSS_HREF, type Menu } from './menus';

const MAX_CATEGORIES = 6;

type FooterProps = {
  about?: string;
  contact?: { email?: string; githubUrl?: string };
  categories?: { name: string; slug: string }[];
  /** Quick Link에 보일 메뉴(기본 전체). RSS 링크는 항상 둔다. */
  menus?: readonly Menu[];
};

// 목록 항목 사이는 tablet 이상에서 8px(UI §5.9). 모바일에서 링크 한 줄이 44x44 터치 타겟(UI §4.2)이 되게 한다. 데스크톱은 글자 크기만큼.
const LINK_CLASS =
  'text-footer-body text-footer-link font-jakarta hover:text-primary-text flex w-fit items-center max-tablet:min-h-11 max-tablet:min-w-11';

function LinkColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-footer-title font-jakarta text-strong mb-4 tablet:mb-6">{title}</h2>
      <ul className="flex flex-col tablet:gap-2">{children}</ul>
    </div>
  );
}

function ContactCard({ email, githubUrl }: { email?: string; githubUrl?: string }) {
  if (!email && !githubUrl) return null;
  return (
    <div className="bg-footer-card border-border flex flex-col gap-7.5 rounded-lg border p-8">
      <h2 className="text-h4 text-strong">Contact Me</h2>
      {/* 연락처 글자(이메일·GitHub)만 복사 방지 예외(.allow-select)다 (프론트엔드 §7). 주소 복사 버튼은 글자가 아니라서 밖에 둔다.
          순서: [이메일 + 주소 복사](자리가 모자라면 버튼만 이메일 바로 아래 줄) → GitHub. 값이 없는 줄은 만들지 않는다 */}
      <div className="flex flex-col items-start gap-2">
        {email && (
          <div className="flex flex-wrap items-start gap-x-4">
            <div className="allow-select">
              <a href={`mailto:${email}`} className={cn(LINK_CLASS, 'min-h-11 break-all')}>
                {email}
              </a>
            </div>
            <div className="flex min-h-11 items-center">
              <CopyTextButton text={email} label="주소 복사" successMessage="주소를 복사했습니다" />
            </div>
          </div>
        )}
        {githubUrl && (
          <div className="allow-select">
            {/* 아이콘은 왼쪽 정렬이라 아이콘 왼쪽 끝이 이메일 글자 왼쪽 끝과 맞는다. 눌리는 영역은 44x44 */}
            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub"
              className={cn(LINK_CLASS, 'min-h-11 min-w-11')}
            >
              <Icon name="github" size={24} />
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function CategoryColumn({ categories }: { categories: FooterProps['categories'] }) {
  const visible = categories?.slice(0, MAX_CATEGORIES) ?? [];
  if (visible.length === 0) return null;

  return (
    <LinkColumn title="Category">
      {visible.map((category) => (
        <li key={category.slug}>
          <Link href={`/blog?category=${encodeURIComponent(category.slug)}`} className={LINK_CLASS}>
            {category.name}
          </Link>
        </li>
      ))}
    </LinkColumn>
  );
}

function QuickLinkColumn({ menus }: { menus: readonly Menu[] }) {
  return (
    <LinkColumn title="Quick Link">
      {menus.map((menu) => (
        <li key={menu.href}>
          <Link href={menu.href} prefetch={menu.prefetch} className={LINK_CLASS}>
            {menu.label}
          </Link>
        </li>
      ))}
      <li>
        {/* 라우트가 아닌 파일이라 next/link 대신 일반 링크 */}
        <a href={RSS_HREF} className={LINK_CLASS}>
          RSS
        </a>
      </li>
    </LinkColumn>
  );
}

// >= 1280은 원본 3덩어리 폭(Info 289 · Links 495 · 카드 392)과 칸 사이 20px(UI §5.9). 칸이 없으면 나머지가 왼쪽부터 이어진다.
// Links 안에서는 Category 칸이 (495 - 80) / 2 = 207.5px로 고정이고, Quick Link는 글자 폭만큼만 차지해 그 칸 80px 앞에 붙는다(오른쪽 정렬).

/**
 * 사이트 Footer (UI §5.9). 값을 받지 못한 칸은 통째로 숨긴다. 소개·연락처는 호출 쪽(SiteChrome)이 프로필에서 넘긴다.
 * role을 명시한 이유: <main> 안에 놓이면(개발 페이지 미리보기) 브라우저가 contentinfo로 보지 않는다.
 */
export function Footer({ about, contact, categories, menus = MENUS }: FooterProps) {
  // 495px 고정 폭과 오른쪽 붙임은 Category 칸 앞 80px을 맞추려는 규칙이다. 칸이 없으면 Quick Link가 앞 칸에서 바로 시작해야 한다.
  const hasCategories = (categories?.length ?? 0) > 0;
  const linksLayout = hasCategories
    ? 'desktop:w-[495px] desktop:grid-cols-[1fr_207.5px] desktop:[&>:first-child]:justify-self-end'
    : 'desktop:grid-cols-1';
  return (
    <footer role="contentinfo" className="bg-footer-bg border-border border-t">
      <Container className="pt-16 pb-8">
        <div className="grid gap-10 tablet:grid-cols-2 laptop:grid-cols-[minmax(0,18rem)_auto_minmax(0,24rem)] laptop:justify-between desktop:flex desktop:justify-start desktop:gap-5">
          {about && (
            <div className="desktop:w-[289px] desktop:shrink-0">
              <h2 className="text-footer-title font-jakarta text-strong mb-4">About</h2>
              <p className="text-footer-body text-muted font-jakarta max-w-70 break-keep wrap-anywhere">
                {about}
              </p>
            </div>
          )}
          <div className={cn('grid grid-cols-2 gap-6 laptop:gap-20 desktop:shrink-0', linksLayout)}>
            <QuickLinkColumn menus={menus} />
            <CategoryColumn categories={categories} />
          </div>
          <div className="tablet:col-span-2 laptop:col-span-1 desktop:w-[392px] desktop:shrink-0 empty:hidden">
            <ContactCard email={contact?.email} githubUrl={contact?.githubUrl} />
          </div>
        </div>
        <div className="border-border mt-16 border-t pt-8">
          {/* UI §5.9: 로고 + 저작권 문구를 gap 2로 붙인 묶음. 모바일은 가운데, tablet 이상은 왼쪽 */}
          <div className="flex flex-col items-center gap-0.5 tablet:items-start">
            {/* 원본 묶음 높이(로고 30 + 문구)에 맞추되, 터치 영역은 ::after로 44px를 유지한다(UI §4.2) */}
            <Logo
              markSize={20}
              className="relative h-7.5 after:absolute after:-inset-y-1.75 after:inset-x-0 after:content-['']"
            />
            <p className="text-footer-body text-muted font-jakarta text-center tablet:text-left">
              © {new Date().getFullYear()} jblog. All rights reserved.
            </p>
          </div>
        </div>
      </Container>
    </footer>
  );
}
