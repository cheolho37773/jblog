import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07a ① 선작성: 경력 섹션 ExperienceSection (지시서 규약 7·11·12, UI §6.4).
 * - 0개면 null(제목까지 생략). section > h2 "Experience" → `ol`(aria-label="경력") > li(API 순서) > h3 "직함 at 회사".
 * - 기간은 formatPeriod(진행 중이면 "2024.03 – 진행 중"). 설명은 전부, 줄바꿈 유지(잘라 내지 않는다, 글자 수 제한 없음).
 * - 로고: 없으면 생략(자리를 비우지 않음), 있으면 `<img alt="">`(장식). 경력 설명은 `.allow-select` 밖(복사 방지 그대로).
 * 크기·간격·색·줄바꿈 계산값은 E2E가 본다.
 */

type ExperienceDto = components['schemas']['ExperienceDto'];
type Props = { items: ExperienceDto[] };

const MODULE_PATH = './ExperienceSection';

async function renderSection(items: ExperienceDto[]) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    ExperienceSection?: ComponentType<Props>;
  };
  if (!mod.ExperienceSection) throw new Error('ExperienceSection export가 없다');
  const Section = mod.ExperienceSection;
  return render(<Section items={items} />);
}

const experience = (overrides: Partial<ExperienceDto> & { id: number }): ExperienceDto => ({
  company: `Company ${overrides.id}`,
  role: `Role ${overrides.id}`,
  startedOn: '2024-03-01',
  endedOn: null,
  logoUrl: null,
  description: `설명 ${overrides.id}`,
  ...overrides,
});

const MULTI_LINE = '첫째 줄입니다.\n둘째 줄입니다.\n\n넷째 줄입니다.';
const LONG_TEXT = `${'아주 긴 설명이 줄줄 이어집니다. '.repeat(40)}끝.`; // 5,000자 한도 안에서 길게
const ITEMS: ExperienceDto[] = [
  experience({
    id: 1,
    company: 'Alpha Labs',
    role: 'Senior Developer',
    startedOn: '2024-03-01',
    endedOn: null,
    logoUrl: '/uploads/dummy-logo-1.png',
  }),
  experience({
    id: 2,
    company: 'Beta Works',
    role: 'Developer',
    startedOn: '2021-09-01',
    endedOn: '2024-02-28',
    logoUrl: null,
    description: MULTI_LINE,
  }),
  experience({
    id: 3,
    company: 'Gamma Systems',
    role: 'Engineer',
    startedOn: '2019-01-01',
    endedOn: '2019-01-31',
    logoUrl: '/uploads/dummy-logo-3.png',
    description: LONG_TEXT,
  }),
];

const list = () => screen.getByRole('list', { name: '경력' });
const items = () => within(list()).getAllByRole('listitem');
const hasClass = (element: Element, name: string) =>
  (element.getAttribute('class') ?? '').split(/\s+/).includes(name);

describe('ExperienceSection: 없을 때 (규약 2)', () => {
  it('경력이 0개면 제목까지 아무것도 그리지 않는다', async () => {
    const { container } = await renderSection([]);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('ExperienceSection: 구성 (규약 7·11)', () => {
  it('섹션 제목은 h2 "Experience"이고 목록 위에 있다', async () => {
    const { container } = await renderSection(ITEMS);

    const heading = screen.getByRole('heading', { level: 2, name: 'Experience' });
    expect(heading).toBeInTheDocument();
    expect(heading.compareDocumentPosition(list()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('section')).not.toBeNull();
  });

  it('제목은 text-display-section·text-gradient-blue 서체 단계다(UI §6.4)', async () => {
    await renderSection(ITEMS);

    const heading = screen.getByRole('heading', { level: 2, name: 'Experience' });
    expect(hasClass(heading, 'text-display-section')).toBe(true);
    expect(hasClass(heading, 'text-gradient-blue')).toBe(true);
  });

  it('항목은 ol의 li이고 개수와 API 순서가 같다', async () => {
    await renderSection(ITEMS);

    expect(list().tagName).toBe('OL');
    expect(items()).toHaveLength(3);
    const titles = items().map(
      (item) => within(item).getByRole('heading', { level: 3 }).textContent,
    );
    expect(titles).toEqual([
      'Senior Developer at Alpha Labs',
      'Developer at Beta Works',
      'Engineer at Gamma Systems',
    ]);
  });

  it('항목 제목은 h3이고, h2는 섹션 제목 하나뿐이다', async () => {
    await renderSection(ITEMS);

    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('항목 제목은 text-exp-title 서체 단계다', async () => {
    await renderSection(ITEMS);

    const heading = within(items()[0]!).getByRole('heading', { level: 3 });
    expect(hasClass(heading, 'text-exp-title')).toBe(true);
  });

  it('순서를 날짜로 다시 정렬하지 않는다(API가 준 순서가 곧 화면 순서)', async () => {
    const reversed = [...ITEMS].reverse();
    await renderSection(reversed);

    const titles = items().map(
      (item) => within(item).getByRole('heading', { level: 3 }).textContent,
    );
    expect(titles[0]).toBe('Engineer at Gamma Systems');
    expect(titles[2]).toBe('Senior Developer at Alpha Labs');
  });
});

describe('ExperienceSection: 기간 (규약 12)', () => {
  it('진행 중이면 "2024.03 – 진행 중"이다', async () => {
    await renderSection(ITEMS);

    expect(within(items()[0]!).getByText('2024.03 – 진행 중')).toBeInTheDocument();
  });

  it('끝난 경력은 "2021.09 – 2024.02"이다', async () => {
    await renderSection(ITEMS);

    expect(within(items()[1]!).getByText('2021.09 – 2024.02')).toBeInTheDocument();
  });

  it('시작과 끝이 같은 달이면 한 번만 보인다', async () => {
    await renderSection(ITEMS);

    expect(within(items()[2]!).getByText('2019.01')).toBeInTheDocument();
  });

  it('기간은 text-b5·text-muted 서체 단계다', async () => {
    await renderSection(ITEMS);

    const period = within(items()[0]!).getByText('2024.03 – 진행 중');
    expect(hasClass(period, 'text-b5')).toBe(true);
    expect(hasClass(period, 'text-muted')).toBe(true);
  });
});

describe('ExperienceSection: 설명 (규약 11)', () => {
  it('설명을 줄바꿈까지 그대로, 전부 보여 준다(잘라 내지 않는다)', async () => {
    await renderSection(ITEMS);

    expect(items()[1]!.textContent).toContain(MULTI_LINE);
    expect(items()[2]!.textContent).toContain(LONG_TEXT);
  });

  it('긴 설명에 줄 수 제한(line-clamp)이나 말줄임 처리가 없다', async () => {
    const { container } = await renderSection(ITEMS);

    expect(container.innerHTML).not.toMatch(/line-clamp|truncate|text-ellipsis/);
  });

  it('설명은 text-exp-body·text-muted이고 줄바꿈을 보존하는 글자다', async () => {
    await renderSection(ITEMS);

    const description = within(items()[1]!).getByText(
      (_, element) => element?.textContent === MULTI_LINE && element.tagName !== 'LI',
    );
    expect(hasClass(description, 'text-exp-body')).toBe(true);
    expect(hasClass(description, 'text-muted')).toBe(true);
    expect(description.getAttribute('class') ?? '').toMatch(/whitespace-pre/);
  });

  it('설명은 HTML로 해석하지 않는다', async () => {
    await renderSection([experience({ id: 9, description: '<b>굵게</b> <script>x</script>' })]);

    expect(list().querySelector('b, script')).toBeNull();
    expect(items()[0]!.textContent).toContain('<b>굵게</b>');
  });

  it('경력 설명은 .allow-select 밖이다(복사 방지 그대로)', async () => {
    const { container } = await renderSection(ITEMS);

    expect(container.querySelector('.allow-select')).toBeNull();
  });
});

describe('ExperienceSection: 로고 (규약 12)', () => {
  it('로고가 있으면 alt가 빈 장식 이미지이고 src는 로고 주소다', async () => {
    await renderSection(ITEMS);

    const image = items()[0]!.querySelector('img')!;
    expect(image.tagName).toBe('IMG');
    expect(image.getAttribute('src')).toBe('/uploads/dummy-logo-1.png');
    expect(image.getAttribute('alt')).toBe('');
  });

  it('로고가 없으면 이미지도 빈 자리도 만들지 않는다', async () => {
    await renderSection(ITEMS);

    expect(items()[1]!.querySelector('img')).toBeNull();
    // 빈 자리를 두지 않는 것(제목이 항목 왼쪽 끝에서 시작)은 E2E가 좌표로 본다.
  });

  it('로고는 접근성 이름을 갖지 않는다(이미지 역할로 노출되지 않는다)', async () => {
    await renderSection(ITEMS);

    expect(within(list()).queryByRole('img')).not.toBeInTheDocument();
  });
});
