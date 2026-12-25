import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import * as simpleIcons from 'simple-icons';
import { describe, expect, it, vi } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-05c ① 선작성: 기술 로고 행 TechLogoRow (지시서 동작 규약 11·12).
 * - 0개면 null. section > h2 "Experience with" → ul(aria-label="기술 스택") > li(API 순서).
 * - 로고는 단색 SVG(currentColor, role="img", 이름=기술 이름). 아이콘 키가 없으면 이름을 글자로.
 * 간격·높이·색은 E2E(/dev/home-portfolio)가 계산값으로 확인한다.
 */

vi.mock('server-only', () => ({}));

type TechStackDto = components['schemas']['TechStackDto'];
type RowProps = { items: TechStackDto[] };

const MODULE_PATH = './TechLogoRow';

async function renderRow(items: TechStackDto[]) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    TechLogoRow?: ComponentType<RowProps>;
  };
  if (!mod.TechLogoRow) throw new Error('TechLogoRow export가 없다');
  const Row = mod.TechLogoRow;
  return render(<Row items={items} />);
}

const stack = (name: string, iconKey: string): TechStackDto => ({
  name,
  slug: name.toLowerCase().replace(/\W+/g, '-'),
  iconKey,
  category: null,
});

const TYPESCRIPT = stack('TypeScript', 'typescript');
const NEXT = stack('Next.js', 'nextdotjs');
const UNKNOWN = stack('Dummy Tool', 'dummyunknownicon');

const typescriptPath = Object.values(simpleIcons).find(
  (icon) =>
    typeof icon === 'object' && icon !== null && 'slug' in icon && icon.slug === 'typescript',
) as { path: string };

describe('TechLogoRow: 구조', () => {
  it('0개면 아무것도 그리지 않는다', async () => {
    const { container } = await renderRow([]);

    expect(container).toBeEmptyDOMElement();
  });

  it('제목 h2 "Experience with"와 aria-label "기술 스택" 목록을 가진 section이다', async () => {
    const { container } = await renderRow([TYPESCRIPT]);

    const section = container.querySelector('section');
    expect(section).not.toBeNull();
    const heading = within(section as HTMLElement).getByRole('heading', {
      level: 2,
      name: 'Experience with',
    });
    expect(heading).toBeInTheDocument();
    expect(within(section as HTMLElement).getByRole('list', { name: '기술 스택' })).toBeVisible();
  });

  it('제목이 목록보다 앞에 있다', async () => {
    await renderRow([TYPESCRIPT]);

    const heading = screen.getByRole('heading', { level: 2, name: 'Experience with' });
    const list = screen.getByRole('list', { name: '기술 스택' });
    expect(heading.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('항목 수만큼 li가 있고 API 순서 그대로다', async () => {
    await renderRow([NEXT, TYPESCRIPT, UNKNOWN]);

    const items = within(screen.getByRole('list', { name: '기술 스택' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent(/Next\.js/);
    expect(items[1]).toBeInTheDocument();
    expect(items[2]).toHaveTextContent('Dummy Tool');
    expect(
      items[0]!.compareDocumentPosition(items[1]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('TechLogoRow: 로고 (규약 12)', () => {
  it('알려진 아이콘은 role="img"이고 이름이 기술 이름인 SVG이다', async () => {
    await renderRow([TYPESCRIPT]);

    const logo = screen.getByRole('img', { name: 'TypeScript' });
    expect(logo.tagName.toLowerCase()).toBe('svg');
  });

  it('SVG는 currentColor로 칠하고 path는 라이브러리 값이다', async () => {
    await renderRow([TYPESCRIPT]);

    const logo = screen.getByRole('img', { name: 'TypeScript' });
    const fill = logo.getAttribute('fill') ?? logo.querySelector('path')?.getAttribute('fill');
    expect(fill).toBe('currentColor');
    expect(logo.querySelector('path')).toHaveAttribute('d', typescriptPath.path);
  });

  it('모르는 아이콘 키는 role="img" 없이 이름을 글자로 보여 준다', async () => {
    await renderRow([UNKNOWN]);

    expect(screen.queryByRole('img', { name: 'Dummy Tool' })).not.toBeInTheDocument();
    expect(screen.getByText('Dummy Tool')).toBeVisible();
    expect(screen.getByRole('list', { name: '기술 스택' }).querySelector('svg')).toBeNull();
  });

  it('알려진 아이콘과 모르는 아이콘이 섞여도 각각 맞게 그린다', async () => {
    await renderRow([TYPESCRIPT, UNKNOWN, NEXT]);

    expect(screen.getByRole('img', { name: 'TypeScript' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Next.js' })).toBeInTheDocument();
    expect(screen.getByText('Dummy Tool')).toBeVisible();
    expect(screen.getAllByRole('img')).toHaveLength(2);
  });
});
