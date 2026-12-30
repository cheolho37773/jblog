import { render, screen, within } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-U8b ① 선작성: Home 소개 영역 미리보기 ProfilePreview (지시서 규약 8~12, 테스트 대상 인터페이스).
 * - props는 모두 폼의 문자열 그대로(앞뒤 공백 포함). 값은 앞뒤 공백을 빼고 그린다.
 * - section 이름 "Home 소개 영역 미리보기"(보이는 h2), 그림은 data-testid="profile-preview" 한 요소이고 inert.
 * - 그림 안에는 링크·버튼·제목(h1~h6)·입력이 없고 span으로만 그린다.
 * - 헤드라인은 공개 ProfileHero와 같은 해석(parseHeadline): 줄바꿈·강조 글자(text-gradient-primary)가 같다.
 * 가정: 헤드라인 요소는 `text-admin-title` 클래스이고 줄이 그 요소의 직접 자식이다(ProfileHero의 span.block과 같은 구조).
 * 크기·색·위치는 E2E(admin-profile-layout.spec.ts)가 본다.
 */

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

type PreviewProps = {
  name: string;
  headline: string;
  intro: string;
  avatarUrl: string;
  resumeUrl: string;
};
type ProfileDto = components['schemas']['ProfileDto'];

const BASE: PreviewProps = {
  name: 'Example Kim',
  headline: '안녕하세요, **Example**입니다.\n백엔드를 만듭니다.',
  intro: '첫 줄 소개\n둘째 줄 소개',
  avatarUrl: '',
  resumeUrl: '',
};

async function draw(extra: Partial<PreviewProps> = {}) {
  const path = './ProfilePreview';
  const mod = (await import(/* @vite-ignore */ path)) as {
    ProfilePreview?: ComponentType<PreviewProps>;
  };
  if (!mod.ProfilePreview) throw new Error('ProfilePreview export가 없다');
  const Preview = mod.ProfilePreview;
  return render(<Preview {...BASE} {...extra} />);
}

const picture = () => screen.getByTestId('profile-preview');
const headlineOf = () => picture().querySelector<HTMLElement>('.text-admin-title')!;
const linesOf = (element: HTMLElement) =>
  [...element.children].map((child) => child.textContent ?? '');
const emphasisOf = (element: Element) =>
  [...element.querySelectorAll('.text-gradient-primary')].map((span) => span.textContent);

describe('구조 (규약 8·11)', () => {
  it('section 이름 "Home 소개 영역 미리보기"와 그 이름의 보이는 h2가 있다', async () => {
    await draw();

    const section = screen.getByRole('region', { name: 'Home 소개 영역 미리보기' });
    const title = within(section).getByRole('heading', {
      level: 2,
      name: 'Home 소개 영역 미리보기',
    });
    expect(title).toBeVisible();
    expect(title).not.toHaveClass('sr-only');
  });

  it('그림은 data-testid="profile-preview" 한 요소이고 inert다', async () => {
    await draw();

    expect(screen.getAllByTestId('profile-preview')).toHaveLength(1);
    expect(picture()).toHaveAttribute('inert');
    expect(screen.getByRole('region', { name: 'Home 소개 영역 미리보기' })).toContainElement(
      picture(),
    );
  });

  it('inert 안에 링크·버튼·제목·입력·tabindex 요소가 없다(span으로 그린다)', async () => {
    await draw({
      resumeUrl: 'https://example.com/resume.pdf',
      avatarUrl: 'https://example.com/a.png',
    });

    expect(
      picture().querySelectorAll('a, button, input, textarea, select, [tabindex]'),
    ).toHaveLength(0);
    expect(picture().querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')).toHaveLength(0);
    expect(picture().querySelectorAll('[href]')).toHaveLength(0);
  });

  it('공개 Hero와 같은 순서: 헤드라인 → 소개문 → "프로젝트 보기"·"기술 글 읽기" → 연락하기', async () => {
    await draw({ resumeUrl: 'https://example.com/resume.pdf' });

    const text = picture().textContent ?? '';
    const order = [
      '백엔드를 만듭니다.',
      '둘째 줄 소개',
      '프로젝트 보기',
      '기술 글 읽기',
      '이력서 다운로드',
      '연락하기',
    ];
    const positions = order.map((part) => text.indexOf(part));
    expect(
      positions.every((position) => position >= 0),
      order.join(' / '),
    ).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});

describe('헤드라인 (규약 8: parseHeadline을 공개 화면과 함께 쓴다)', () => {
  it('강조 글자는 text-gradient-primary이고 줄바꿈마다 줄이 나뉜다', async () => {
    await draw();

    expect(linesOf(headlineOf())).toEqual(['안녕하세요, Example입니다.', '백엔드를 만듭니다.']);
    expect(emphasisOf(headlineOf())).toEqual(['Example']);
  });

  it('헤드라인은 text-admin-title이고 가운데 정렬이다', async () => {
    await draw();

    expect(headlineOf()).toHaveClass('text-admin-title');
    expect(headlineOf()).toHaveClass('text-center');
  });

  it.each([
    { name: '빈 줄은 버린다', headline: '앞 줄\n\n뒷 줄', lines: ['앞 줄', '뒷 줄'], emphasis: [] },
    {
      name: 'CRLF도 줄바꿈이다',
      headline: '앞 줄\r\n**뒷** 줄',
      lines: ['앞 줄', '뒷 줄'],
      emphasis: ['뒷'],
    },
    {
      name: '짝 없는 별표는 글자 그대로다',
      headline: '짝 없는 ** 별표',
      lines: ['짝 없는 ** 별표'],
      emphasis: [],
    },
    {
      name: '빈 ****은 강조가 아니다',
      headline: '빈 **** 별표',
      lines: ['빈 **** 별표'],
      emphasis: [],
    },
    {
      name: '한 줄에 강조가 둘',
      headline: '**하나** 그리고 **둘**',
      lines: ['하나 그리고 둘'],
      emphasis: ['하나', '둘'],
    },
    {
      name: 'HTML은 해석하지 않는다',
      headline: '<b>굵게</b> **강조**',
      lines: ['<b>굵게</b> 강조'],
      emphasis: ['강조'],
    },
  ])('$name', async ({ headline, lines, emphasis }) => {
    await draw({ headline });

    expect(linesOf(headlineOf())).toEqual(lines);
    expect(emphasisOf(headlineOf())).toEqual(emphasis);
    expect(picture().querySelector('b')).toBeNull();
  });

  it('같은 값을 공개 ProfileHero에 주면 줄과 강조 글자가 똑같다', async () => {
    const headline = '앞 **강조** 뒤\n\n**둘째** 줄 ** 짝없음\n빈 **** 끝';
    await draw({ headline });
    const heroPath = '../../profile/components/ProfileHero';
    const heroMod = (await import(/* @vite-ignore */ heroPath)) as {
      ProfileHero: ComponentType<{ profile: ProfileDto; projectsHref: string }>;
    };
    const Hero = heroMod.ProfileHero;
    const profile: ProfileDto = {
      name: 'Example Kim',
      title: 'Dev',
      headline,
      intro: '소개',
      bio: 'bio',
      email: 'dev@example.com',
      avatarUrl: null,
      resumeUrl: null,
      socialLinks: [],
    };
    const { container } = render(<Hero profile={profile} projectsHref="/projects" />);

    const hero = container.querySelector('h1')!;
    expect(linesOf(headlineOf())).toEqual(linesOf(hero));
    expect(emphasisOf(headlineOf())).toEqual(emphasisOf(hero));
  });

  it('앞뒤 공백을 빼고 그린다(저장되는 값과 같게)', async () => {
    await draw({ headline: '  \n  앞뒤 공백  \n  ' });

    expect(linesOf(headlineOf()).map((line) => line.trim())).toEqual(['앞뒤 공백']);
    expect(headlineOf().textContent).toBe('앞뒤 공백');
  });
});

describe('소개문 (규약 8)', () => {
  it('줄바꿈을 유지한다(whitespace-pre-line)', async () => {
    await draw({ intro: '첫 줄\n둘째 줄' });

    const intro = within(picture()).getByText(/첫 줄/);
    expect(intro).toHaveClass('whitespace-pre-line');
    expect(intro.textContent).toBe('첫 줄\n둘째 줄');
  });

  it('앞뒤 공백을 빼고 그린다', async () => {
    await draw({ intro: '\n  소개문  \n' });

    expect(within(picture()).getByText('소개문').textContent).toBe('소개문');
  });
});

describe('아바타 (규약 8)', () => {
  it('그릴 수 있는 주소면 그림을 그린다(앞뒤 공백은 뺀다)', async () => {
    await draw({ avatarUrl: '  https://example.com/a.png  ' });

    const image = picture().querySelector('img')!;
    expect(image).not.toBeNull();
    expect(image.getAttribute('src')).toContain('example.com/a.png');
    expect(image.getAttribute('src')).not.toMatch(/\s/);
  });

  it('/uploads/ 경로도 그린다', async () => {
    await draw({ avatarUrl: '/uploads/2026/12/me.png' });

    expect(picture().querySelector('img')?.getAttribute('src')).toContain(
      '/uploads/2026/12/me.png',
    );
  });

  it.each([
    '',
    '   ',
    'h',
    'https://',
    'javascript:alert(1)',
    'ftp://example.com/a.png',
    '/uploads/',
  ])('그릴 수 없는 주소(%j)면 그림 없이 이름 첫 글자를 보인다', async (avatarUrl) => {
    await draw({ avatarUrl, name: '  민준 Kim ' });

    expect(picture().querySelector('img')).toBeNull();
    expect(within(picture()).getByText('민')).toBeInTheDocument();
  });

  it('이름이 영문이면 첫 글자를 대문자로 보인다', async () => {
    await draw({ name: 'example Kim' });

    expect(within(picture()).getByText('E')).toBeInTheDocument();
  });

  it('이름도 비면 이름 첫 글자 없이 원만 그린다', async () => {
    await draw({ name: '   ', avatarUrl: '' });

    expect(picture()).toBeInTheDocument();
    expect(picture().querySelector('img')).toBeNull();
    expect(within(picture()).queryByText(/^[A-Z가-힣]$/)).toBeNull();
  });
});

describe('이력서 문구 (규약 8)', () => {
  it('열 수 있는 주소일 때만 "이력서 다운로드"를 보인다', async () => {
    const { rerender } = await draw({ resumeUrl: 'https://example.com/resume.pdf' });
    expect(within(picture()).getByText(/이력서 다운로드/)).toBeInTheDocument();
    expect(within(picture()).getByText(/연락하기/)).toBeInTheDocument();

    const path = './ProfilePreview';
    const { ProfilePreview } = (await import(/* @vite-ignore */ path)) as {
      ProfilePreview: ComponentType<PreviewProps>;
    };
    for (const resumeUrl of ['', '  ', 'javascript:alert(1)', 'https://', '/other/a.pdf']) {
      rerender(<ProfilePreview {...BASE} resumeUrl={resumeUrl} />);
      expect(within(picture()).queryByText(/이력서 다운로드/), resumeUrl).toBeNull();
      expect(within(picture()).getByText(/연락하기/)).toBeInTheDocument();
    }
    rerender(<ProfilePreview {...BASE} resumeUrl="/uploads/2026/12/resume.pdf" />);
    expect(within(picture()).getByText(/이력서 다운로드/)).toBeInTheDocument();
  });
});

describe('비어 있을 때 (규약 9)', () => {
  it('헤드라인이 비면 안내를 muted·text-b5로 보인다', async () => {
    await draw({ headline: '  \n ' });

    const hint = within(picture()).getByText('헤드라인을 입력하면 여기에 보입니다.');
    expect(hint).toHaveClass('text-muted', 'text-b5');
    expect(picture().querySelector('.text-gradient-primary')).toBeNull();
  });

  it('소개문이 비면 안내를 muted·text-b5로 보인다', async () => {
    await draw({ intro: '' });

    const hint = within(picture()).getByText('소개문을 입력하면 여기에 보입니다.');
    expect(hint).toHaveClass('text-muted', 'text-b5');
  });

  it('값이 있으면 안내는 없다', async () => {
    await draw();

    expect(screen.queryByText('헤드라인을 입력하면 여기에 보입니다.')).toBeNull();
    expect(screen.queryByText('소개문을 입력하면 여기에 보입니다.')).toBeNull();
  });
});

describe('넘침 (규약 12)', () => {
  it('긴 단어·긴 소개문은 줄바꿈 클래스(wrap-anywhere)로 카드 밖으로 넘치지 않게 한다', async () => {
    const longHeadline = 'h'.repeat(300);
    const longIntro = 'i'.repeat(300);
    await draw({ headline: longHeadline, intro: longIntro });

    expect(headlineOf()).toHaveClass('wrap-anywhere');
    expect(within(picture()).getByText(longIntro).className).toMatch(
      /wrap-anywhere|break-all|break-words/,
    );
  });
});
