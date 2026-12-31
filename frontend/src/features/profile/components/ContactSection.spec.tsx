import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07a ① 선작성: 연락처 ContactSection (지시서 규약 13·14, UI §6.5).
 * - `section#contact`(bg-bg-subtle, scroll-mt-28). 제목 h2 "Contact"(text-h3) 바로 아래에 이메일 줄. 안내 문단(`<p>`)은 없다(개발자 결정 2026-12-26).
 * - 이메일: 메일 아이콘 + `mailto:` 링크(주소 글자) + "주소 복사" 버튼(주소만 복사). 소셜 아이콘(plain, 24), 이력서가 있으면 "이력서 다운로드"(새 탭).
 * - 복사 방지 예외(.allow-select): 이메일·소셜만. 제목·이력서 링크는 보호 그대로.
 * 크기·간격·배경 폭·스크롤 여백 계산값은 E2E가 본다.
 */

type Profile = Pick<components['schemas']['ProfileDto'], 'email' | 'socialLinks' | 'resumeUrl'>;
type Props = { profile: Profile };

const MODULE_PATH = './ContactSection';

async function renderContact(overrides: Partial<Profile> = {}) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    ContactSection?: ComponentType<Props>;
  };
  if (!mod.ContactSection) throw new Error('ContactSection export가 없다');
  const Contact = mod.ContactSection;
  return render(<Contact profile={{ ...PROFILE, ...overrides }} />);
}

const EMAIL = 'dummy.contact@example.com';
const RESUME_URL = 'https://resume.example.invalid/dummy.pdf';
const PROFILE: Profile = {
  email: EMAIL,
  resumeUrl: RESUME_URL,
  socialLinks: [
    { type: 'github', url: 'https://github.example.invalid/dummy' },
    { type: 'linkedin', url: 'https://linkedin.example.invalid/in/dummy' },
    { type: 'youtube', url: 'https://youtube.example.invalid/@dummy' },
  ],
};

const section = (container: HTMLElement) => container.querySelector<HTMLElement>('section#contact');
const hasClass = (element: Element, name: string) =>
  (element.getAttribute('class') ?? '').split(/\s+/).includes(name);
const stubClipboard = (writeText: ReturnType<typeof vi.fn>) =>
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ContactSection: 구성 (규약 13)', () => {
  it('id가 contact인 section이고 bg-bg-subtle 배경이다', async () => {
    const { container } = await renderContact();

    const root = section(container);
    expect(root).not.toBeNull();
    expect(hasClass(root!, 'bg-bg-subtle')).toBe(true);
  });

  it('고정 Navbar에 가리지 않게 scroll-mt-28이다', async () => {
    const { container } = await renderContact();

    expect(hasClass(section(container)!, 'scroll-mt-28')).toBe(true);
  });

  it('제목은 h2 "Contact"(text-h3)이다', async () => {
    await renderContact();

    const heading = screen.getByRole('heading', { level: 2, name: 'Contact' });
    expect(hasClass(heading, 'text-h3')).toBe(true);
  });

  it('안내 문단(<p>)이 없다 — 제목 바로 아래에 이메일 줄이 온다', async () => {
    const { container } = await renderContact();

    expect(container.querySelector('p')).toBeNull();
    expect(container.textContent).not.toContain('프로젝트나 채용 관련 문의');
  });

  it('제목 단계: h2 하나뿐이고 h1·h3은 없다', async () => {
    await renderContact();

    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });
});

describe('ContactSection: 이메일 (규약 13)', () => {
  it('이메일은 mailto 링크이고 글자는 주소 그대로다', async () => {
    await renderContact();

    const link = screen.getByRole('link', { name: EMAIL });
    expect(link).toHaveAttribute('href', `mailto:${EMAIL}`);
    expect(link).not.toHaveAttribute('target', '_blank');
  });

  it('아이콘은 모두 장식이다(이미지 역할로 노출되지 않는다)', async () => {
    const { container } = await renderContact();

    expect(container.querySelector('[role="img"]')).toBeNull();
    expect(container.querySelectorAll('svg').length).toBeGreaterThan(0);
  });

  it('"주소 복사" 버튼이 있고 눌러도 이메일 주소만 복사한다(mailto:·다른 글자 제외)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    await renderContact();

    const button = screen.getByRole('button', { name: '주소 복사' });
    await act(async () => void fireEvent.click(button));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(EMAIL);
    expect(screen.getByText('주소를 복사했습니다').closest('[role="status"]')).not.toBeNull();
  });

  it('권한이 거부되면 "복사하지 못했습니다"를 알린다', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError')));
    await renderContact();

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '주소 복사' })));

    expect(screen.getByText('복사하지 못했습니다')).toBeInTheDocument();
  });

  it('이메일 글자는 .allow-select 안이다(선택·복사 가능)', async () => {
    await renderContact();

    expect(screen.getByRole('link', { name: EMAIL }).closest('.allow-select')).not.toBeNull();
  });
});

describe('ContactSection: 소셜·이력서 (규약 8·13)', () => {
  it('소셜 아이콘이 API 순서대로 있고 새 탭이다', async () => {
    await renderContact();

    const list = screen.getByRole('list', { name: '소셜 링크' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(PROFILE.socialLinks.map((link) => link.url));
    for (const name of ['GitHub (새 탭)', 'LinkedIn (새 탭)', 'YouTube (새 탭)']) {
      const link = within(list).getByRole('link', { name });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel') ?? '').toMatch(/noopener/);
      expect(link.getAttribute('rel') ?? '').toMatch(/noreferrer/);
    }
  });

  it('소셜 아이콘은 24다(Footer의 24와 같다)', async () => {
    await renderContact();

    const list = screen.getByRole('list', { name: '소셜 링크' });
    for (const svg of list.querySelectorAll('svg')) {
      expect(svg).toHaveAttribute('width', '24');
    }
  });

  it('소셜 링크는 .allow-select 안이다', async () => {
    await renderContact();

    for (const link of within(screen.getByRole('list', { name: '소셜 링크' })).getAllByRole(
      'link',
    )) {
      expect(link.closest('.allow-select')).not.toBeNull();
    }
  });

  it('소셜이 0개면 소셜 줄이 없다(이메일은 그대로)', async () => {
    await renderContact({ socialLinks: [] });

    expect(screen.queryByRole('list', { name: '소셜 링크' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: EMAIL })).toBeInTheDocument();
  });

  it('이력서가 있으면 "이력서 다운로드"가 새 탭 링크다', async () => {
    await renderContact();

    const link = screen.getByRole('link', { name: '이력서 다운로드' });
    expect(link).toHaveAttribute('href', RESUME_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel') ?? '').toMatch(/noopener/);
    expect(link.getAttribute('rel') ?? '').toMatch(/noreferrer/);
  });

  it('이력서가 없으면 링크가 없다', async () => {
    await renderContact({ resumeUrl: null });

    expect(screen.queryByRole('link', { name: '이력서 다운로드' })).not.toBeInTheDocument();
  });
});

describe('ContactSection: 복사 방지 (규약 14)', () => {
  it('제목·이력서 링크는 .allow-select 밖이다(보호 그대로)', async () => {
    await renderContact();

    expect(screen.getByRole('heading', { name: 'Contact' }).closest('.allow-select')).toBeNull();
    expect(
      screen.getByRole('link', { name: '이력서 다운로드' }).closest('.allow-select'),
    ).toBeNull();
  });

  it('섹션 전체를 .allow-select로 감싸지 않는다(연락처에서 본문까지 걸친 선택이 막혀야 한다)', async () => {
    const { container } = await renderContact();

    expect(section(container)!.closest('.allow-select')).toBeNull();
    expect(hasClass(section(container)!, 'allow-select')).toBe(false);
  });
});

describe('ContactSection: 클라이언트 코드', () => {
  it('주소 복사 버튼 말고는 상호작용 요소가 없다(버튼은 하나)', async () => {
    await renderContact();

    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
