import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  pendingForever,
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  installDesktopMatchMedia,
  installNodeFormData,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';
import {
  FakeProjects,
  TEXT,
  THUMBNAIL_URL,
  button,
  chosenRow,
  chosenTechs,
  describedBy,
  field,
  fillRequired,
  hold,
  installProjectApis,
  isOn,
  isTechPickerOpen,
  newClient,
  openEditor,
  openTechPicker,
  panelCard,
  pickTech,
  politeText,
  renderEditor,
  save,
  saveButton,
  saveCalls,
  sidePanel,
  switchOf,
  techGroup,
  techToggle,
  toggle,
  type,
  waitForCalls,
  workRow,
  workRowStates,
} from '../../../../test/admin/projects-harness';

/**
 * M4-U7 ① 선작성: 프로젝트 편집 화면의 작업 줄·두 열·카드·"기술 추가" 여닫기 (지시서 동작 규약 5~12).
 * 색·크기·위치는 e2e/admin-projects-layout.spec.ts가 본다. 저장·검사·이탈 요청 동작은 .save·.validation·.leave 스펙이 그대로 본다.
 * 본문 입력(CodeMirror)은 <textarea> 모의다.
 */

const http = installHttpMock();

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/admin/projects/new',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: vi.fn(),
}));
vi.mock('@/components/markdown-editor/MarkdownSourceInput', async () => {
  const harness = await import('../../../../test/admin/post-editor-harness');
  return {
    MarkdownSourceInput: harness.MockMarkdownSourceInput,
    default: harness.MockMarkdownSourceInput,
  };
});
vi.mock('next/font/google', async () =>
  (await import('../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);
vi.mock('@/lib/markdown-editor/render-preview', async () => {
  const { previewNodeOf } = await import('../../../../test/admin/post-editor-harness');
  return {
    renderPreview: async (markdown: string) => ({ ok: true, node: previewNodeOf(markdown) }),
    MAX_PREVIEW_CHARS: 200_000,
  };
});
vi.mock('server-only', () => ({}));
// 고른 기술 줄의 로고 조회(서버 액션).
const iconLookup = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tech-icons/tech-icon-actions', () => ({
  searchTechIconsAction: vi.fn(),
  lookupTechIconsAction: (keys: string[]) => iconLookup(keys),
}));

const LOGO_PATH = 'M0 0h1v1z';
const foundLogos = async (keys: string[]) => ({
  ok: true,
  icons: keys.map((key) => ({ key, title: key, path: LOGO_PATH })),
});

let server: FakeProjects;
let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  iconLookup.mockReset().mockImplementation(foundLogos);
  http.reset();
  Object.values(nav).forEach((mock) => mock.mockClear());
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  installDesktopMatchMedia();
  location = mockLocation('/admin/projects/new');
  restoreFormData = await installNodeFormData();
  server = new FakeProjects();
  media = new FakeMediaApi();
  installProjectApis(http, server, media);
  client = newClient();
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
  vi.restoreAllMocks();
});

const before = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const headings = (root: HTMLElement) =>
  within(root)
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent?.trim());
const thumbnailGroup = () => screen.getByRole('group', { name: '썸네일' });
const svgClass = (element: Element) => element.querySelector('svg')?.getAttribute('class') ?? '';
/** 줄 안의 로고 그림(버튼 안의 아이콘은 제외). */
const logoOf = (name: string) =>
  [...chosenRow(name).querySelectorAll('svg')].find((svg) => !svg.closest('button'));

describe('작업 줄 (규약 5)', () => {
  it('새 프로젝트: group "프로젝트 작업" 안에 목록 링크(ArrowLeft)·보이는 h1·저장 버튼(Check)이 이 순서로 있고 상태 표시는 없다', async () => {
    await openEditor(client, 'new');

    const row = workRow();
    const link = within(row).getByRole('link', { name: '프로젝트 목록으로' });
    const title = within(row).getByRole('heading', { level: 1, name: '새 프로젝트' });
    expect(link).toHaveAttribute('href', '/admin/projects');
    expect(svgClass(link)).toContain('lucide-arrow-left');
    expect(title).toHaveClass('text-h4');
    expect(title).not.toHaveClass('sr-only');
    expect(within(row).getByRole('button', { name: '저장' })).toBe(saveButton());
    expect(svgClass(saveButton())).toContain('lucide-check');
    expect(before(link, title)).toBe(true);
    expect(before(title, saveButton())).toBe(true);
    expect(workRowStates()).toEqual([]);
  });

  it('옛 "목록으로" 링크와 화면 맨 위 따로 놓인 h1은 없다', async () => {
    await openEditor(client, 'new');

    expect(screen.queryByRole('link', { name: '목록으로' })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(workRow()).toContainElement(screen.getByRole('heading', { level: 1 }));
  });

  it.each([
    [1, ['공개']],
    [2, ['비공개']],
  ])('편집: h1 "프로젝트 편집", 상태는 저장된 값 기준이다(id %i → %j)', async (id, states) => {
    await openEditor(client, id);

    expect(
      within(workRow()).getByRole('heading', { level: 1, name: '프로젝트 편집' }),
    ).toBeVisible();
    expect(workRowStates()).toEqual(states);
  });

  it('스위치를 바꿔도 저장하기 전에는 상태가 바뀌지 않고, 저장이 끝나면 바뀐다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);

    toggle('공개');
    expect(isOn(switchOf('공개'))).toBe(false);
    expect(workRowStates()).toEqual(['공개']);
    save();
    await waitForCalls(() => saveCalls(http), 1);
    expect(workRowStates()).toEqual(['공개']);
    await update.release();

    await waitFor(() => expect(workRowStates()).toEqual(['비공개']));
  });

  it('저장하지 않으면 요청도 없다: 스위치는 폼 값만 바꾼다', async () => {
    await openEditor(client, 1);

    toggle('공개');
    toggle('Featured');

    expect(isOn(switchOf('공개'))).toBe(false);
    expect(isOn(switchOf('Featured'))).toBe(false);
    expect(saveCalls(http)).toEqual([]);
    expect(http.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('새 프로젝트를 처음 저장하면 그때부터 저장된 값 기준 상태가 생긴다', async () => {
    await openEditor(client, 'new');
    fillRequired();

    save();

    await waitFor(() => expect(workRowStates()).toEqual(['비공개']));
    expect(within(workRow()).getByRole('heading', { level: 1 })).toHaveTextContent('프로젝트 편집');
  });

  it('저장 안내(저장 중…·저장되지 않은 변경이 있습니다)는 작업 줄 안의 aria-live="polite"에 있다', async () => {
    const update = hold(server, 'update');
    await openEditor(client, 1);
    expect(workRow().querySelector('[aria-live="polite"]')).not.toBeNull();
    expect(politeText()).not.toContain(TEXT.unsaved);

    type('제목', '고친 제목');
    const unsaved = within(workRow()).getByText(TEXT.unsaved);
    expect(unsaved.closest('[aria-live="polite"]')).not.toBeNull();
    save();
    await waitForCalls(() => saveCalls(http), 1);

    expect(within(workRow()).getByText(TEXT.saving)).toBeInTheDocument();
    await update.release();
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
  });

  it('aria-live="polite" 영역은 알릴 것이 없어도 두 곳(작업 줄·결과 안내)에 늘 있다', async () => {
    await openEditor(client, 1);

    expect(document.querySelectorAll('[aria-live="polite"]').length).toBeGreaterThanOrEqual(2);
    expect(workRow().querySelectorAll('[aria-live="polite"]').length).toBeGreaterThanOrEqual(1);
    expect(politeText().replace(/[\s|]/g, '')).toBe('');
  });

  it('결과 안내는 작업 줄 안이 아니라 그 아래에 보인다. 실패(alert)도 같다', async () => {
    await openEditor(client, 1);
    type('제목', '고침');
    save();

    const notice = await screen.findByText(TEXT.saved);
    expect(workRow()).not.toContainElement(notice);
    expect(before(workRow(), notice)).toBe(true);
  });

  it('저장이 실패하면 alert도 작업 줄 아래에 보인다', async () => {
    server.on.update = () => errorResponse(500, 'INTERNAL_ERROR');
    await openEditor(client, 1);
    type('제목', '고침');
    save();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TEXT.saveFailed);
    expect(workRow()).not.toContainElement(alert);
    expect(before(workRow(), alert)).toBe(true);
  });

  it.each([
    ['불러오는 중', () => pendingForever()],
    ['없는 프로젝트', () => errorResponse(404, 'PROJECT_NOT_FOUND')],
    ['불러오기 실패', () => errorResponse(500, 'INTERNAL_ERROR')],
  ])(
    '%s 화면의 h1은 관리자 제목 모양(text-admin-title)이고 작업 줄은 없다',
    async (_name, reply) => {
      server.on.get = reply;
      await renderEditor(client, 1);

      await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument());
      if (_name !== '불러오는 중')
        await screen.findByText(/프로젝트를 (찾을 수 없습니다|불러오지 못했습니다)/);
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toHaveClass('text-admin-title');
      expect(heading).not.toHaveClass('sr-only');
      expect(screen.queryByRole('group', { name: '프로젝트 작업' })).toBeNull();
    },
  );
});

describe('두 열·카드 (규약 6~10)', () => {
  it('오른쪽 열은 complementary "프로젝트 설정"이고 카드 제목(h2)이 공개 설정·썸네일·기간과 링크·기술스택 순서다', async () => {
    await openEditor(client, 1);

    expect(headings(sidePanel())).toEqual(['공개 설정', '썸네일', '기간과 링크', '기술스택']);
  });

  it('왼쪽에는 카드 "기본 정보"(제목·한 줄 요약) → 본문 편집기가 이 순서로 있고 모두 오른쪽 열 밖이다', async () => {
    await openEditor(client, 'new');

    const basics = panelCard('기본 정보');
    expect(sidePanel()).not.toContainElement(basics);
    expect(within(basics).getByLabelText('제목')).toBe(field('제목'));
    expect(within(basics).getByLabelText('한 줄 요약')).toBe(field('한 줄 요약'));
    expect(describedBy(field('한 줄 요약'))).toContain('카드에 보이는 문장입니다. 0/60');
    const source = await sourceInput();
    expect(basics).not.toContainElement(source);
    expect(sidePanel()).not.toContainElement(source);
    expect(before(basics, source)).toBe(true);
  });

  it('본문 편집기는 두 열 중 왼쪽에 있어 문서 순서로 오른쪽 열보다 앞이다(좁은 폭은 본문이 먼저)', async () => {
    await openEditor(client, 'new');

    expect(before(await sourceInput(), sidePanel())).toBe(true);
    expect(before(workRow(), panelCard('기본 정보'))).toBe(true);
  });

  it('공개 설정 카드: 스위치 "공개"·"Featured"와 "주소" 입력이 이 순서로 있고 체크박스는 없다', async () => {
    await openEditor(client, 1);

    const card = panelCard('공개 설정');
    const items = [
      within(card).getByRole('switch', { name: '공개' }),
      within(card).getByRole('switch', { name: 'Featured' }),
      within(card).getByLabelText('주소'),
    ];
    for (const [index, element] of items.slice(1).entries()) {
      expect(before(items[index]!, element)).toBe(true);
    }
    expect(screen.queryByRole('checkbox', { name: '공개' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Featured' })).toBeNull();
    expect(isOn(items[0]!)).toBe(true);
    expect(isOn(items[1]!)).toBe(true);
  });

  it('Featured 스위치의 안내는 aria-describedby로 이어진다', async () => {
    await openEditor(client, 'new');

    expect(describedBy(switchOf('Featured'))).toContain(TEXT.featuredHelp);
    expect(isOn(switchOf('공개'))).toBe(false);
    expect(isOn(switchOf('Featured'))).toBe(false);
  });

  it('스위치는 누를 때마다 켜짐과 꺼짐이 바뀐다', async () => {
    await openEditor(client, 'new');

    toggle('공개');
    expect(isOn(switchOf('공개'))).toBe(true);
    expect(isOn(switchOf('Featured'))).toBe(false);
    toggle('공개');
    expect(isOn(switchOf('공개'))).toBe(false);
  });

  it('썸네일 카드: 값이 없으면 미리보기 자리(점선 상자·안내) → "이미지 선택" 버튼 → "썸네일 URL" 입력 순서다', async () => {
    await openEditor(client, 'new');

    const card = panelCard('썸네일');
    expect(within(card).queryByRole('img', { name: '썸네일 미리보기' })).toBeNull();
    const box = card.querySelector('[class*="border-dashed"]')!;
    expect(box, '점선 상자').not.toBeNull();
    expect(svgClass(box)).toContain('lucide-image-plus');
    const hint = within(card).getByText(TEXT.thumbnailEmpty);
    const pick = within(card).getByRole('button', { name: '이미지 선택' });
    expect(before(box, pick)).toBe(true);
    expect(before(pick, field('썸네일 URL'))).toBe(true);
    expect(card.contains(hint)).toBe(true);
  });

  it('썸네일 값이 있으면 점선 상자 대신 미리보기 이미지가 먼저이고, 버튼의 보이는 글자는 "지우기"(이름은 "썸네일 지우기")다', async () => {
    await openEditor(client, 1);

    const card = panelCard('썸네일');
    const preview = within(card).getByRole('img', { name: '썸네일 미리보기' });
    expect(preview).toHaveAttribute('src', THUMBNAIL_URL);
    expect(card.querySelector('[class*="border-dashed"]')).toBeNull();
    const pick = within(card).getByRole('button', { name: '이미지 선택' });
    const clear = within(card).getByRole('button', { name: '썸네일 지우기' });
    expect(clear).toHaveTextContent(/^지우기$/);
    expect(pick.querySelector('svg')).not.toBeNull();
    expect(before(preview, pick)).toBe(true);
    expect(before(pick, clear)).toBe(true);
    expect(before(clear, field('썸네일 URL'))).toBe(true);
    expect(thumbnailGroup()).toContainElement(clear);
  });

  it('썸네일을 지우면 값이 비고 포커스는 "이미지 선택"으로 간다. 값이 없으면 지우기는 꺼져 있다', async () => {
    await openEditor(client, 1);
    const clear = within(thumbnailGroup()).getByRole('button', { name: '썸네일 지우기' });
    clear.focus();

    fireEvent.click(clear);

    expect(field('썸네일 URL')).toHaveValue('');
    expect(within(thumbnailGroup()).getByRole('button', { name: '썸네일 지우기' })).toBeDisabled();
    await waitFor(() =>
      expect(within(thumbnailGroup()).getByRole('button', { name: '이미지 선택' })).toHaveFocus(),
    );
  });

  it('기간과 링크 카드: 시작일·종료일·역할·GitHub 주소·데모 주소가 이 순서로 있다', async () => {
    await openEditor(client, 1);

    const card = panelCard('기간과 링크');
    const names = ['시작일', '종료일', '역할', 'GitHub 주소', '데모 주소'] as const;
    for (const name of names) expect(card).toContainElement(field(name));
    for (const [index, name] of names.slice(1).entries()) {
      expect(before(field(names[index]!), field(name))).toBe(true);
    }
    expect(field('시작일')).toHaveAttribute('type', 'date');
    expect(describedBy(field('종료일'))).toContain(TEXT.endedOnHelp);
  });

  it('기술스택 카드는 group "기술스택"을 담고, 안내 → 고른 기술 목록 → "기술 추가" 버튼 순서다', async () => {
    await openEditor(client, 1);

    const card = panelCard('기술스택');
    expect(card).toContainElement(techGroup());
    const help = within(techGroup()).getByText(TEXT.techHelp);
    const list = within(techGroup()).getByRole('list', { name: '고른 기술' });
    expect(before(help, list)).toBe(true);
    expect(before(list, techToggle())).toBe(true);
  });

  it('주소 입력은 전부 라벨로 찾힌다(이름 정확히 일치): "주소"와 "GitHub 주소"가 섞이지 않는다', async () => {
    await openEditor(client, 1);

    expect(field('주소')).toHaveValue('alpha');
    expect(field('GitHub 주소')).toHaveValue('https://git.example.com/alpha');
  });
});

describe('"기술 추가" 여닫기 (규약 11)', () => {
  const checkboxes = () => within(techGroup()).queryAllByRole('checkbox');

  it('처음에는 접혀 있다: aria-expanded=false이고 aria-controls가 가리키는 자리가 있으며 체크박스는 화면과 스크린리더에 없다', async () => {
    await renderEditor(client, 1);
    await sourceInput();
    await screen.findByRole('button', { name: 'NestJS 빼기' });

    expect(techToggle()).toHaveAttribute('aria-expanded', 'false');
    const controlled = techToggle().getAttribute('aria-controls');
    expect(controlled).toBeTruthy();
    expect(checkboxes()).toEqual([]);
    expect(screen.queryByRole('checkbox', { name: 'NestJS' })).toBeNull();
    const region = document.getElementById(controlled!);
    // 자리가 있다면 비어 있거나 숨겨져 있어야 한다. 없어도 된다(펼칠 때 그린다).
    if (region) expect(within(region).queryAllByRole('checkbox')).toEqual([]);
  });

  it('"기술 추가"는 Plus 아이콘이 있는 버튼이다', async () => {
    await openEditor(client, 'new');

    expect(svgClass(techToggle())).toContain('lucide-plus');
  });

  it('누르면 바로 아래에 서버 순서의 체크박스 목록이 펼쳐지고 aria-expanded가 true다', async () => {
    await openEditor(client, 'new');

    fireEvent.click(techToggle());

    expect(techToggle()).toHaveAttribute('aria-expanded', 'true');
    const names = checkboxes().map((box) =>
      (box as HTMLInputElement).labels?.[0]?.textContent?.trim(),
    );
    expect(names).toEqual(['NestJS', 'TypeScript', 'Docker', 'PostgreSQL']);
    const region = document.getElementById(techToggle().getAttribute('aria-controls')!)!;
    for (const box of checkboxes()) expect(region).toContainElement(box);
    expect(before(techToggle(), checkboxes()[0]!), '버튼 아래').toBe(true);
  });

  it('다시 누르면 접히고 체크박스가 사라지되 고른 값은 그대로다', async () => {
    await openEditor(client, 'new');
    pickTech('Docker');
    pickTech('NestJS');

    fireEvent.click(techToggle());

    expect(isTechPickerOpen()).toBe(false);
    expect(checkboxes()).toEqual([]);
    expect(chosenTechs()).toEqual(['Docker', 'NestJS']);
    openTechPicker();
    expect(screen.getByRole('checkbox', { name: 'Docker' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'TypeScript' })).not.toBeChecked();
  });

  it('하나를 골라도 접지 않는다', async () => {
    await openEditor(client, 'new');
    openTechPicker();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Docker' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'NestJS' }));

    expect(isTechPickerOpen()).toBe(true);
    expect(checkboxes()).toHaveLength(4);
  });

  it('접힌 채로 저장해도 고른 기술이 저장 요청에 실린다', async () => {
    await openEditor(client, 'new');
    fillRequired();
    pickTech('Docker');
    pickTech('NestJS');
    fireEvent.click(techToggle());

    save();

    await waitForCalls(() => saveCalls(http), 1);
    expect(JSON.parse(saveCalls(http)[0]!.body!)).toMatchObject({ techStackIds: [14, 12] });
  });

  it('조회 실패 alert는 접혀 있어도 보인다', async () => {
    server.on.tech = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderEditor(client, 1);

    expect(await screen.findByText(TEXT.techFailed)).toBeVisible();
    expect(isTechPickerOpen()).toBe(false);
    expect(screen.getByText(TEXT.techFailed)).toHaveAttribute('role', 'alert');
  });

  it('등록한 기술이 없다는 안내와 링크는 접혀 있어도 보인다', async () => {
    server.tech = [];
    await renderEditor(client, 'new');

    const notice = await within(techGroup()).findByText(/등록한 프로젝트 기술스택이 없습니다\./);
    expect(notice).toBeVisible();
    expect(isTechPickerOpen()).toBe(false);
    expect(within(techGroup()).getByRole('link')).toHaveAttribute(
      'href',
      '/admin/tech-stacks/project',
    );
  });

  it('"20개까지 고를 수 있습니다."는 접어도 보인다', async () => {
    server.tech = Array.from({ length: 21 }, (_, index) => ({
      ...server.tech[0]!,
      id: 100 + index,
      name: `기술 ${index + 1}`,
      slug: `tech-${index + 1}`,
    }));
    await openEditor(client, 'new');
    for (let index = 1; index <= 20; index += 1) pickTech(`기술 ${index}`);

    fireEvent.click(techToggle());

    expect(isTechPickerOpen()).toBe(false);
    expect(checkboxes()).toEqual([]);
    expect(screen.getByText(TEXT.techLimit)).toBeVisible();
  });

  it('"삭제된 기술"은 접혀 있어도 보인다', async () => {
    server.tech = server.tech.filter((tech) => tech.name !== 'NestJS');
    await renderEditor(client, 1);

    expect(await screen.findByText(TEXT.techDeleted)).toBeVisible();
    expect(isTechPickerOpen()).toBe(false);
  });

  it('고른 기술이 하나도 없어도 "기술 추가" 버튼과 안내는 있다', async () => {
    await openEditor(client, 'new');

    expect(techToggle()).toBeEnabled();
    expect(within(techGroup()).getByText(TEXT.techHelp)).toBeInTheDocument();
    expect(chosenTechs()).toEqual([]);
  });
});

describe('고른 기술 줄의 로고 (규약 11)', () => {
  it('줄마다 로고(장식 그림) → 이름 → 위·아래·빼기 버튼 순서이고 로고는 aria-hidden이다', async () => {
    await openEditor(client, 1);

    await waitFor(() => expect(logoOf('NestJS')).toBeDefined());
    const row = chosenRow('NestJS');
    const logo = logoOf('NestJS')!;
    expect(logo).toHaveAttribute('aria-hidden', 'true');
    expect(logo.querySelector('path')).toHaveAttribute('d', LOGO_PATH);
    expect(before(logo, within(row).getByText('NestJS'))).toBe(true);
    expect(before(within(row).getByText('NestJS'), button('NestJS 위로 이동'))).toBe(true);
    expect(before(button('NestJS 위로 이동'), button('NestJS 아래로 이동'))).toBe(true);
    expect(before(button('NestJS 아래로 이동'), button('NestJS 빼기'))).toBe(true);
    expect(svgClass(button('NestJS 빼기'))).toContain('lucide-x');
    expect(button('NestJS 빼기').textContent?.trim()).toBe('');
  });

  it('로고 조회는 고른 기술의 아이콘 키로 한 번 부른다', async () => {
    await openEditor(client, 1);

    await waitFor(() => expect(iconLookup).toHaveBeenCalled());
    expect(iconLookup.mock.calls.every(([keys]) => (keys as string[]).includes('docker'))).toBe(
      true,
    );
  });

  it('조회 중에는 로고 자리가 비어 있고(Box도 없다) 이름과 버튼은 쓸 수 있다', async () => {
    iconLookup.mockImplementation(() => pendingForever());
    await renderEditor(client, 1);

    await screen.findByRole('button', { name: 'NestJS 빼기' });

    expect(logoOf('NestJS')).toBeUndefined();
    expect(chosenRow('NestJS').querySelector('svg.lucide-box')).toBeNull();
    expect(button('NestJS 위로 이동')).toBeEnabled();
  });

  it('조회가 실패해도 로고 자리는 빈 채로 이름·순서·빼기가 쓰이고 저장도 된다', async () => {
    iconLookup.mockImplementation(async () => ({ ok: false, reason: 'unauthorized' }));
    await openEditor(client, 1);

    await waitFor(() => expect(iconLookup).toHaveBeenCalled());
    expect(logoOf('NestJS')).toBeUndefined();
    expect(chosenRow('NestJS').querySelector('svg.lucide-box')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button('NestJS 위로 이동'));
    expect(chosenTechs()).toEqual(['NestJS', 'PostgreSQL', 'TypeScript']);
    save();
    await waitForCalls(() => saveCalls(http), 1);
    expect(JSON.parse(saveCalls(http)[0]!.body!)).toEqual({ techStackIds: [12, 13, 11] });
  });

  it('맞는 로고가 없으면(조회는 됐는데 비어 있음) Box 아이콘을 둔다', async () => {
    iconLookup.mockImplementation(async () => ({ ok: true, icons: [] }));
    await openEditor(client, 1);

    await waitFor(() => expect(chosenRow('NestJS').querySelector('svg.lucide-box')).not.toBeNull());
    expect(chosenRow('NestJS').querySelector('svg.lucide-box')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });
});

// ───────────────────────── M4-U7 ③ 독립 검증으로 더한 것 ─────────────────────────

describe('로고 조회는 기술을 더하고 빼도 다시 보내지 않는다 (규약 11)', () => {
  it('기술을 고르고 빼도 로고 조회 요청은 늘지 않고, 새로 고른 기술도 로고가 바로 나온다', async () => {
    // 기술마다 아이콘 키가 달라야 "고른 기술의 키로 다시 조회"하는 구현이 요청을 늘려 드러난다.
    server.tech = server.tech.map((tech) => ({ ...tech, iconKey: `icon-${tech.id}` }));
    await openEditor(client, 1);
    await waitFor(() => expect(logoOf('NestJS')).toBeDefined());
    const lookups = iconLookup.mock.calls.length;

    pickTech('Docker');
    await waitFor(() => expect(chosenTechs()).toContain('Docker'));
    expect(logoOf('Docker')).toBeDefined();
    fireEvent.click(button('Docker 빼기'));
    fireEvent.click(button('NestJS 빼기'));
    await waitFor(() => expect(chosenTechs()).toEqual(['PostgreSQL', 'TypeScript']));

    expect(logoOf('PostgreSQL')).toBeDefined();
    expect(iconLookup.mock.calls).toHaveLength(lookups);
  });

  it('기술 목록 조회가 실패해도 저장된 기술의 로고는 나오고 실패 안내는 접혀 있어도 보인다', async () => {
    server.on.tech = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderEditor(client, 1);
    await sourceInput();

    await waitFor(() => expect(logoOf('NestJS')).toBeDefined());
    expect(logoOf('PostgreSQL')).toBeDefined();
    expect(isTechPickerOpen()).toBe(false);
    expect(await screen.findByText(TEXT.techFailed)).toBeVisible();
  });

  it('로고 조회가 실패해도 기술을 더하고 빼는 데 쓰이고 이름과 버튼이 남는다', async () => {
    iconLookup.mockImplementation(async () => ({ ok: false, reason: 'unauthorized' }));
    await openEditor(client, 1);

    pickTech('Docker');
    expect(button('Docker 빼기')).toBeEnabled();
    expect(button('Docker 위로 이동')).toBeEnabled();
    expect(chosenRow('Docker').querySelector('svg.lucide-box')).toBeNull();
    fireEvent.click(button('Docker 빼기'));
    expect(chosenTechs()).not.toContain('Docker');
  });
});

describe('상태 표시는 저장된 값 기준이다: 저장이 실패하면 그대로다 (규약 5)', () => {
  it('공개를 끄고 저장이 500으로 실패해도 작업 줄 상태는 "공개"로 남는다', async () => {
    server.on.update = () => errorResponse(500, 'INTERNAL_ERROR');
    await openEditor(client, 1);

    toggle('공개');
    save();

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
    expect(isOn(switchOf('공개'))).toBe(false);
    expect(workRowStates()).toEqual(['공개']);
  });
});
