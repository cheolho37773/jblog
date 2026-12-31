import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { Button } from '@/components/ui/Button';
import type { components } from '@/generated/api-types';

/**
 * M4-07a ① 선작성: 소셜 링크 묶음 SocialLinks (지시서 규약 6·8·9·13).
 * - `ul`(aria-label="소셜 링크") > li > a. 0개면 null(줄 생략). API 순서 그대로.
 * - 새 탭 + rel="noopener noreferrer". 접근 가능한 이름은 "GitHub"·"LinkedIn"·"X"·"YouTube"·"웹사이트" 뒤에 " (새 탭)".
 * - variant: 'button'(작성자 소개: Button icon variant, 아이콘 16) / 'plain'(연락처: 아이콘만, 24). 연락처의 소셜은 `.allow-select`는 호출하는 쪽이 정한다.
 * 간격·터치 영역은 E2E가 계산값으로 확인한다.
 */

type SocialLinkDto = components['schemas']['SocialLinkDto'];
type Variant = 'button' | 'plain';
type Props = { links: SocialLinkDto[]; variant: Variant };

const MODULE_PATH = './SocialLinks';

async function renderLinks(links: SocialLinkDto[], variant: Variant = 'button') {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    SocialLinks?: ComponentType<Props>;
  };
  if (!mod.SocialLinks) throw new Error('SocialLinks export가 없다');
  const Links = mod.SocialLinks;
  return render(<Links links={links} variant={variant} />);
}

const LINKS: SocialLinkDto[] = [
  { type: 'github', url: 'https://github.example.invalid/dummy' },
  { type: 'x', url: 'https://x.example.invalid/dummy' },
  { type: 'linkedin', url: 'https://linkedin.example.invalid/in/dummy' },
  { type: 'youtube', url: 'https://youtube.example.invalid/@dummy' },
  { type: 'website', url: 'https://site.example.invalid/' },
];
const NAMES = ['GitHub', 'X', 'LinkedIn', 'YouTube', '웹사이트'].map((name) => `${name} (새 탭)`);

const list = () => screen.getByRole('list', { name: '소셜 링크' });
const classesOf = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/);

/** 기대하는 클래스는 Button이 그린 결과와 같다(클래스 이름을 복사해 두지 않는다). */
function iconButtonClasses(): string[] {
  const { container, unmount } = render(
    <Button asChild variant="icon">
      <a href="/dummy">x</a>
    </Button>,
  );
  const classes = classesOf(container.querySelector('a')!).filter(Boolean);
  unmount();
  return classes;
}

describe.each<Variant>(['button', 'plain'])('SocialLinks (%s)', (variant) => {
  it('0개면 아무것도 그리지 않는다(줄 생략)', async () => {
    const { container } = await renderLinks([], variant);

    expect(container).toBeEmptyDOMElement();
  });

  it('링크마다 이름·주소가 맞고 API 순서 그대로다(종류 순서로 정렬하지 않는다)', async () => {
    await renderLinks(LINKS, variant);

    const links = within(list()).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('aria-label') ?? link.textContent)).toEqual(NAMES);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(LINKS.map((link) => link.url));
  });

  it('접근 가능한 이름으로 링크를 찾을 수 있다', async () => {
    await renderLinks(LINKS, variant);

    for (const name of NAMES) expect(screen.getByRole('link', { name })).toBeInTheDocument();
  });

  it('모든 링크는 새 탭이고 rel에 noopener noreferrer가 있다', async () => {
    await renderLinks(LINKS, variant);

    for (const link of within(list()).getAllByRole('link')) {
      expect(link).toHaveAttribute('target', '_blank');
      expect((link.getAttribute('rel') ?? '').split(/\s+/)).toEqual(
        expect.arrayContaining(['noopener', 'noreferrer']),
      );
    }
  });

  it('링크마다 장식 아이콘(svg)이 하나다', async () => {
    await renderLinks(LINKS, variant);

    for (const link of within(list()).getAllByRole('link')) {
      const icons = link.querySelectorAll('svg');
      expect(icons).toHaveLength(1);
      expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('하나만 있어도 목록이다', async () => {
    await renderLinks([LINKS[0]!], variant);

    expect(within(list()).getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('SocialLinks: 모양', () => {
  it('button: 링크가 Button icon variant 모양이고 아이콘은 16이다', async () => {
    await renderLinks(LINKS, 'button');

    for (const link of within(list()).getAllByRole('link')) {
      const classes = classesOf(link);
      for (const expected of iconButtonClasses()) expect(classes).toContain(expected);
      expect(link.querySelector('svg')).toHaveAttribute('width', '16');
      expect(link.querySelector('svg')).toHaveAttribute('height', '16');
    }
  });

  it('plain: 버튼 배경 없이 아이콘만이고 24다', async () => {
    await renderLinks(LINKS, 'plain');

    for (const link of within(list()).getAllByRole('link')) {
      expect(classesOf(link)).not.toContain('bg-icon-button-bg');
      expect(link.querySelector('svg')).toHaveAttribute('width', '24');
      expect(link.querySelector('svg')).toHaveAttribute('height', '24');
    }
  });
});
