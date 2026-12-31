import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, within } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-05c ① 선작성: 프로필 Hero ProfileHero (지시서 동작 규약 5·7~10·16).
 * - 헤드라인이 h1(줄바꿈·`**강조**` → text-gradient-primary span, HTML 해석 없음). 소개문은 줄바꿈 유지.
 * - 아바타: 이미지가 있으면 alt=이름 이미지, 없으면 이름 첫 글자. CTA "프로젝트 보기"(projectsHref)·"기술 글 읽기"(/blog).
 * - 보조 링크: 이력서(있을 때만, 새 탭, noopener noreferrer) · 연락하기(/about#contact). `·`는 장식이고 둘 다 있을 때만.
 * - /about#contact 링크는 prefetch 기본값(M4-07a 규약 15: 페이지가 생겨 prefetch={false}를 걷어 냄). next/link를 prefetch 값이 보이는 가짜로 바꿔 확인한다.
 * 크기·간격·색은 E2E(/dev/home-portfolio)가 계산값으로 확인한다.
 */

vi.mock('next/link', () => ({
  default: ({
    href,
    prefetch,
    children,
    ...rest
  }: {
    href: string;
    prefetch?: boolean;
    children: ReactNode;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

type ProfileDto = components['schemas']['ProfileDto'];
type HeroProps = { profile: ProfileDto; projectsHref: string };

const MODULE_PATH = './ProfileHero';

async function renderHero(overrides: Partial<ProfileDto> = {}, projectsHref = '/projects') {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    ProfileHero?: ComponentType<HeroProps>;
  };
  if (!mod.ProfileHero) throw new Error('ProfileHero export가 없다');
  const Hero = mod.ProfileHero;
  return render(<Hero profile={makeProfile(overrides)} projectsHref={projectsHref} />);
}

function makeProfile(overrides: Partial<ProfileDto>): ProfileDto {
  return {
    name: 'Dummy Kim',
    title: 'Backend Developer',
    headline: '더미 **헤드라인**',
    intro: '더미 소개문입니다.',
    bio: '더미 약력',
    email: 'dummy@example.com',
    avatarUrl: null,
    resumeUrl: null,
    socialLinks: [],
    ...overrides,
  };
}

const RESUME_URL = 'https://example.com/dummy-resume.pdf';

describe('ProfileHero: 헤드라인 h1 (규약 5·7)', () => {
  it('헤드라인이 h1 하나이다', async () => {
    await renderHero();

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('`**강조**`는 text-gradient-primary 요소가 되고 별표는 보이지 않는다', async () => {
    await renderHero({ headline: '더미 **헤드라인**' });

    const heading = screen.getByRole('heading', { level: 1 });
    const emphasis = within(heading).getByText('헤드라인');
    expect(emphasis).toHaveClass('text-gradient-primary');
    expect(heading.textContent).not.toContain('**');
    expect(within(heading).getByText(/더미/)).toBeInTheDocument();
  });

  it('여러 강조는 각각 gradient 요소이고 강조 밖 글자는 아니다', async () => {
    await renderHero({ headline: '**하나** 그리고 **둘**' });

    const heading = screen.getByRole('heading', { level: 1 });
    expect(within(heading).getByText('하나')).toHaveClass('text-gradient-primary');
    expect(within(heading).getByText('둘')).toHaveClass('text-gradient-primary');
    expect(heading.querySelectorAll('.text-gradient-primary')).toHaveLength(2);
  });

  it('줄바꿈마다 줄이 나뉘고 빈 줄은 없다', async () => {
    await renderHero({ headline: '첫째 줄\r\n\r\n둘째 줄' });

    const heading = screen.getByRole('heading', { level: 1 });
    expect(within(heading).getByText(/첫째 줄/)).toBeInTheDocument();
    expect(within(heading).getByText(/둘째 줄/)).toBeInTheDocument();
    // 두 줄이 이어 붙지 않고 줄 요소(또는 br)로 나뉜다
    expect(heading.querySelector('br') !== null || heading.children.length >= 2).toBe(true);
    expect(heading.textContent).not.toContain('\r');
  });

  it('짝 없는 **는 적은 그대로 보이고 강조가 없다', async () => {
    await renderHero({ headline: '짝 없는 ** 별표' });

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toContain('**');
    expect(heading.querySelector('.text-gradient-primary')).toBeNull();
  });

  it('HTML은 해석하지 않고 글자로 보여 준다', async () => {
    const { container } = await renderHero({ headline: '<b>굵게</b> <script>x</script>' });

    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('<b>굵게</b>');
  });

  it('디자인 토큰 글자 클래스를 쓴다(display-hero·font-display·strong·가운데)', async () => {
    await renderHero();

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveClass('text-display-hero', 'font-display', 'text-strong', 'text-center');
  });

  it('한글은 단어 단위로 줄을 바꾸고(break-keep) 한 줄보다 긴 단어만 꺾는다(wrap-anywhere)', async () => {
    await renderHero();

    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('break-keep', 'wrap-anywhere');
  });
});

describe('ProfileHero: 아바타 (규약 8)', () => {
  it('이미지가 있으면 alt가 이름인 이미지를 보여 준다', async () => {
    await renderHero({ avatarUrl: '/uploads/dummy-avatar.png' });

    const avatar = screen.getByRole('img', { name: 'Dummy Kim' });
    expect(avatar.tagName.toLowerCase()).toBe('img');
    expect(avatar.getAttribute('src')).toContain('dummy-avatar.png');
  });

  it('이미지가 없으면 이름 첫 글자를 보여 주고 이름으로 접근할 수 있다', async () => {
    await renderHero({ avatarUrl: null, name: 'Dummy Kim' });

    expect(screen.getByRole('img', { name: 'Dummy Kim' })).toBeInTheDocument();
    expect(screen.getByText('D')).toBeInTheDocument();
  });
});

describe('ProfileHero: 소개문 (규약 8)', () => {
  it('소개문 글자를 보여 주고 줄바꿈을 유지한다', async () => {
    const { container } = await renderHero({ intro: '첫 줄 소개\n둘째 줄 소개' });

    const paragraph = screen.getByText(/첫 줄 소개/).closest('p');
    expect(paragraph).not.toBeNull();
    expect(paragraph).toHaveTextContent('둘째 줄 소개');
    const keepsBreaks =
      paragraph!.className.includes('whitespace-pre') || paragraph!.querySelector('br') !== null;
    expect(keepsBreaks).toBe(true);
    expect(container.querySelector('script')).toBeNull();
  });

  it('토큰 글자 클래스를 쓴다(intro·font-display·body)', async () => {
    await renderHero({ intro: '소개' });

    const paragraph = screen.getByText('소개').closest('p');
    expect(paragraph).toHaveClass('text-intro', 'font-display', 'text-body');
  });
});

describe('ProfileHero: CTA (규약 9)', () => {
  it('"프로젝트 보기"는 projectsHref로 간다 (#projects)', async () => {
    await renderHero({}, '#projects');

    expect(screen.getByRole('link', { name: '프로젝트 보기' })).toHaveAttribute(
      'href',
      '#projects',
    );
  });

  it('"프로젝트 보기"는 projectsHref로 간다 (/projects)', async () => {
    await renderHero({}, '/projects');

    expect(screen.getByRole('link', { name: '프로젝트 보기' })).toHaveAttribute(
      'href',
      '/projects',
    );
  });

  it('"기술 글 읽기"는 /blog로 간다', async () => {
    await renderHero();

    expect(screen.getByRole('link', { name: '기술 글 읽기' })).toHaveAttribute('href', '/blog');
  });

  it('"프로젝트 보기"가 "기술 글 읽기"보다 앞에 있다', async () => {
    await renderHero();

    const first = screen.getByRole('link', { name: '프로젝트 보기' });
    const second = screen.getByRole('link', { name: '기술 글 읽기' });
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('/projects 링크는 prefetch를 끄지 않는다 (M4-06a 규약 11)', async () => {
    await renderHero({}, '/projects');

    expect(screen.getByRole('link', { name: '프로젝트 보기' })).not.toHaveAttribute(
      'data-prefetch',
      'false',
    );
  });
});

describe('ProfileHero: 보조 링크 (규약 10)', () => {
  it('이력서가 있으면 새 탭으로 여는 "이력서 다운로드" 링크가 있다', async () => {
    await renderHero({ resumeUrl: RESUME_URL });

    const link = screen.getByRole('link', { name: '이력서 다운로드' });
    expect(link).toHaveAttribute('href', RESUME_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  });

  it('이력서가 없으면 "이력서 다운로드" 링크가 없다', async () => {
    await renderHero({ resumeUrl: null });

    expect(screen.queryByRole('link', { name: '이력서 다운로드' })).not.toBeInTheDocument();
  });

  it('"연락하기"는 /about#contact로 가고 prefetch를 끄지 않는다 — 기본값이다 (M4-07a 규약 15)', async () => {
    await renderHero({ resumeUrl: RESUME_URL });

    const link = screen.getByRole('link', { name: '연락하기' });
    expect(link).toHaveAttribute('href', '/about#contact');
    expect(link).not.toHaveAttribute('data-prefetch', 'false');
  });

  it('ProfileHero.tsx에 "/about은 M4-07에서 생긴다" 같은 낡은 주석이 남아 있지 않다 (M4-07a 규약 15)', () => {
    const source = readFileSync(path.resolve(__dirname, 'ProfileHero.tsx'), 'utf8');

    expect(source).not.toMatch(/M4-07에서 생긴다|prefetch=\{false\}/);
  });

  it('둘 다 있으면 장식 `·` 구분자가 하나 있고 보조 기술에서 숨겨진다', async () => {
    const { container } = await renderHero({ resumeUrl: RESUME_URL });

    const separators = [...container.querySelectorAll('[aria-hidden="true"]')].filter(
      (element) => element.textContent?.trim() === '·',
    );
    expect(separators).toHaveLength(1);
  });

  it('이력서가 없으면 "연락하기"만 남고 `·` 구분자가 없다', async () => {
    const { container } = await renderHero({ resumeUrl: null });

    expect(screen.getByRole('link', { name: '연락하기' })).toBeInTheDocument();
    expect(container.textContent).not.toContain('·');
  });

  it('보조 링크는 muted 글자 토큰을 쓴다', async () => {
    await renderHero({ resumeUrl: RESUME_URL });

    for (const name of ['이력서 다운로드', '연락하기']) {
      expect(screen.getByRole('link', { name })).toHaveClass('text-b4', 'text-muted');
    }
  });
});
