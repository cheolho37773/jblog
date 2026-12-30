import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ADMIN_SEED_PATH } from './fixtures/server';
import { signIn } from './helpers/admin';
import {
  BLOCKING_IMPACTS,
  bottom,
  color,
  CONTROL_SIZE,
  expectStyles,
  type Fixtures,
  middleY,
  openAdminScreen,
  PX,
  type Rect,
  rectOf,
  rgb,
  right,
  sizeLabel,
  SIZES,
  type Size,
  status,
  STATUS_COLORS,
  TRANSPARENT,
} from './helpers/admin-table-layout';
import { FIXTURE_API_ORIGIN } from './helpers/post';
import {
  chooseEditorAction,
  editorMenu,
  editorMenuButton,
  editorMenuItem,
  expectEditorStates,
  openEditorMenu,
  openSeoFields,
  seoToggle,
  workRow,
} from './helpers/post-editor';
import {
  freezeColorTransitions,
  pinTheme,
  THEMES,
  waitForFonts,
  type Theme,
} from './helpers/theme';

// M4-U6 ① 선작성: 관리자 새 글·글 수정 화면의 배치 (지시서 동작 규약 1~15). prod 프로젝트, 픽스처 API.
// 두 테마 × 1440·1024·768·375·320에서 계산된 색·크기·위치를 본다. 스크린샷 비교는 CI 기준 이미지가 맡는다.
// 저장·발행·충돌·즉시 반영 요청은 admin-posts·admin-post-conflicts·admin-post-instant가, 카드 안 항목의 구성은 단위 시험이 본다.

const ONE_LINE_WIDTH = 1440;
const LAPTOP = 1024;
const TABLET = 768;
const SIDE_MIN_WIDTH = 288;
const SIDE_RATIO = 0.28;
const FIELD_HEIGHT = 46;
const TAG_HEIGHT = 26;
const TALL_BODY = 640;
const SHORT_BODY = 360;
const COLUMN_PX = 3;
const COVER_URL = '/uploads/fixtures/cover-indigo.png';
const CARD_TITLES = ['분류', '커버와 요약', '주소와 검색 노출'];
const DISCARD = '작업본 폐기';
const UNPUBLISH = '비공개로 전환';

type State = 'DRAFT' | 'PUBLISHED' | 'SCHEDULED';
type Request = APIRequestContext;

async function seedPost(request: Request, state: State, withDraft = false): Promise<number> {
  const response = await request.post(`${FIXTURE_API_ORIGIN}${ADMIN_SEED_PATH}`, {
    data: { state, withDraft },
  });
  expect(response.status(), '시험 글 만들기').toBe(201);
  return ((await response.json()) as { post: { id: number } }).post.id;
}

interface OpenOptions {
  size: Size;
  theme?: Theme;
  /** 'new'면 새 글 화면, 아니면 이 상태의 글을 만들어 연다. */
  post: 'new' | { state: State; withDraft?: boolean };
}

async function openEditor(
  { page, context, request, baseURL }: Fixtures,
  { size, theme = 'light', post }: OpenOptions,
) {
  await pinTheme(page, theme);
  await freezeColorTransitions(page);
  await page.setViewportSize({ width: size.width, height: size.height });
  await signIn(context, baseURL);
  const id = post === 'new' ? 'new' : await seedPost(request, post.state, post.withDraft);
  await page.goto(`/admin/posts/${id}`);
  await expect(source(page)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await waitForFonts(page);
}

const source = (page: Page) => page.locator('.cm-content');
const titleBox = (page: Page) => page.getByRole('textbox', { name: '제목', exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: '발행 설정', exact: true });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Markdown 서식', exact: true });
const tablist = (page: Page) => page.getByRole('tablist', { name: '편집 화면', exact: true });
const tab = (page: Page, name: string) => tablist(page).getByRole('tab', { name, exact: true });
const rowButton = (page: Page, name: string) =>
  workRow(page).getByRole('button', { name, exact: true });
const cardHeading = (page: Page, name: string) =>
  panel(page).getByRole('heading', { level: 2, name, exact: true });

/** 도구 모음과 본문 입력을 함께 담고 1px 테두리·radius 12를 가진 가장 가까운 상자. */
const editorBox = (page: Page) => nearestBox(source(page), 'has-toolbar');
/** 카드 제목을 담은 1px 테두리·radius 12 상자. */
const cardOf = (page: Page, name: string) => nearestBox(cardHeading(page, name), 'any');

/** 구조에 기대지 않고 모양으로 상자를 찾는다. 찾은 요소에 표시를 붙여 locator로 돌려준다. */
async function nearestBox(inner: Locator, kind: 'has-toolbar' | 'any'): Promise<Locator> {
  const mark = await inner.evaluate((element, wanted) => {
    for (let box = element.parentElement; box; box = box.parentElement) {
      const style = getComputedStyle(box);
      const bordered = ['top', 'right', 'bottom', 'left'].every(
        (side) => style.getPropertyValue(`border-${side}-width`) === '1px',
      );
      const rounded = style.borderTopLeftRadius === '12px';
      const complete = wanted === 'any' || box.querySelector('[role="toolbar"]') !== null;
      if (!bordered || !rounded || !complete) continue;
      box.dataset.testBox ??= Math.random().toString(36).slice(2);
      return box.dataset.testBox;
    }
    return null;
  }, kind);
  expect(mark, '1px 테두리·radius 12인 상자').not.toBeNull();
  return inner.page().locator(`[data-test-box="${mark}"]`);
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: 가로로 넘치지 않는다`).toBeLessThanOrEqual(innerWidth);
}

/** 안쪽 상자가 바깥 상자의 좌우를 벗어나지 않는다. */
function expectInside(inner: Rect, outer: Rect, label: string) {
  expect(inner.x, `${label}: 왼쪽`).toBeGreaterThanOrEqual(outer.x - PX);
  expect(right(inner), `${label}: 오른쪽`).toBeLessThanOrEqual(right(outer) + PX);
}

async function expectMinHeight(locator: Locator, min: number, label: string) {
  expect((await rectOf(locator)).height, `${label} 높이`).toBeGreaterThanOrEqual(min - 0.5);
}

/** 상태 표시: 배경·글자색·높이 26. */
async function expectStateTag(
  page: Page,
  text: string,
  { tone, theme }: { tone: keyof typeof STATUS_COLORS; theme: Theme },
) {
  const tag = workRow(page).locator('span').getByText(text, { exact: true }).last();
  const expected = status(tone, theme);
  await expectStyles(
    tag,
    { 'background-color': expected.background, color: expected.text, height: `${TAG_HEIGHT}px` },
    `상태 "${text}"`,
  );
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => BLOCKING_IMPACTS.includes(violation.impact ?? ''))
    .map(({ id, nodes }) => ({ rule: id, targets: nodes.map((node) => node.target.join(' ')) }));
}

for (const theme of THEMES) {
  for (const size of SIZES) {
    const twoColumns = size.width >= LAPTOP;

    test.describe(`관리자 글 편집 ${sizeLabel(size)} ${theme}`, () => {
      test('작업 줄(규약 1~4): 판 모양, 왼쪽 상태·안내와 오른쪽 버튼, h1은 스크린 리더만', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'PUBLISHED', withDraft: true } },
        );
        const row = workRow(page);

        await expectStyles(
          row,
          {
            'border-top-width': '1px',
            'border-top-color': color('adminLine', theme),
            'border-top-left-radius': '12px',
            'padding-top': '12px',
            'padding-bottom': '12px',
            'padding-left': '16px',
            'padding-right': '16px',
          },
          '작업 줄',
        );
        const heading = await rectOf(page.getByRole('heading', { level: 1 }));
        expect(heading.width, 'h1은 보이지 않는다(sr-only)').toBeLessThanOrEqual(1);

        await expectStateTag(page, '발행', { tone: 'success', theme });
        await expectStateTag(page, '편집 중', { tone: 'draft', theme });
        await expect(row.getByText(/^마지막 저장 \d{2}:\d{2}$/)).toBeVisible();

        await expectStyles(
          rowButton(page, '임시저장'),
          {
            'background-color': color('surface', theme),
            'border-top-color': color('borderStrong', theme),
            'border-top-left-radius': '8px',
          },
          '임시저장(보조)',
        );
        await expectStyles(
          rowButton(page, '수정사항 발행'),
          {
            'background-color': color('primaryStrong', theme),
            color: color('onPrimary', theme),
            'border-top-left-radius': '8px',
          },
          '수정사항 발행(주)',
        );
        const preview = row.getByRole('link', { name: '미리보기', exact: true });
        await expectStyles(preview, { 'background-color': TRANSPARENT }, '미리보기(글자)');
        await expect(preview.locator('svg')).toHaveCount(1);
        await expect(rowButton(page, '수정사항 발행').locator('svg')).toHaveCount(1);

        const rowRect = await rectOf(row);
        const controls = [
          row.getByRole('link', { name: '글 목록으로', exact: true }),
          preview,
          rowButton(page, '임시저장'),
          rowButton(page, '수정사항 발행'),
          editorMenuButton(page),
        ];
        for (const control of controls) {
          await expectMinHeight(control, CONTROL_SIZE, '작업 줄의 버튼·링크');
          expectInside(await rectOf(control), rowRect, '작업 줄의 버튼·링크');
        }
        const back = await rectOf(controls[0]!);
        const menu = await rectOf(editorMenuButton(page));
        const state = await rectOf(row.getByText('편집 중', { exact: true }));
        if (size.width >= ONE_LINE_WIDTH) {
          // 한 줄에 다 들어가는 폭(더 좁으면 줄이 바뀔 수 있다): 목록 링크·상태가 왼쪽, 버튼이 오른쪽 끝에 붙는다.
          expect(Math.abs(middleY(back) - middleY(menu)), '한 줄').toBeLessThanOrEqual(PX);
          expect(right(back), '목록 링크 → 상태').toBeLessThanOrEqual(state.x + PX);
          expect(Math.abs(rowRect.x + 17 - back.x), '왼쪽 끝').toBeLessThanOrEqual(12);
          expect(Math.abs(right(rowRect) - 17 - right(menu)), '오른쪽 끝').toBeLessThanOrEqual(12);
        }
        await expectNoHorizontalOverflow(page, '글 편집');
      });

      test('배치(규약 8): 작업 줄은 맨 위 전체 폭, 1024 이상은 두 열(오른쪽 28%·최소 288), 미만은 한 열', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'PUBLISHED', withDraft: true } },
        );
        const row = await rectOf(workRow(page));
        const title = await rectOf(titleBox(page));
        const editor = await rectOf(await editorBox(page));
        const side = await rectOf(panel(page));

        const mainInner = await page.getByRole('main').evaluate((element) => {
          const style = getComputedStyle(element);
          const { x, width } = element.getBoundingClientRect();
          const start = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
          const end = parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth);
          return { x: x + start, width: width - start - end };
        });
        expect(Math.abs(row.x - mainInner.x), '작업 줄 왼쪽').toBeLessThanOrEqual(PX);
        expect(Math.abs(row.width - mainInner.width), '작업 줄 폭').toBeLessThanOrEqual(PX);
        expect(bottom(row), '작업 줄이 제목 위').toBeLessThanOrEqual(title.y);
        expect(bottom(row), '작업 줄이 카드 위').toBeLessThanOrEqual(side.y);
        expect(bottom(title), '제목이 편집기 위').toBeLessThanOrEqual(editor.y);
        expect(Math.abs(title.width - editor.width), '제목과 편집기 폭').toBeLessThanOrEqual(PX);

        if (twoColumns) {
          const expected = Math.max(SIDE_MIN_WIDTH, mainInner.width * SIDE_RATIO);
          expect(Math.abs(side.width - expected), '오른쪽 열 폭').toBeLessThanOrEqual(COLUMN_PX);
          expect(right(editor), '편집기가 카드 왼쪽').toBeLessThan(side.x);
          expect(Math.abs(right(side) - right(row)), '오른쪽 끝 맞춤').toBeLessThanOrEqual(PX);
          expect(side.y, '카드가 편집기와 나란히').toBeLessThan(editor.y + PX);
        } else {
          expect(side.y, '편집기 다음에 카드').toBeGreaterThanOrEqual(bottom(editor));
          expect(Math.abs(side.width - row.width), '카드 열 폭').toBeLessThanOrEqual(PX);
        }
      });

      test('제목·편집기(규약 9·10): 입력칸, 하나로 묶인 상자, 도구 줄과 밑줄 탭, 본문 최소 높이', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'PUBLISHED' } },
        );

        await expectStyles(
          titleBox(page),
          {
            'background-color': color('surface', theme),
            'border-top-width': '1px',
            'border-top-color': color('borderStrong', theme),
            'border-top-left-radius': '8px',
            'font-size': '20px',
            'font-weight': '600',
            'line-height': '24px',
          },
          '제목 입력칸',
        );
        const label = await rectOf(page.locator('label').getByText('제목', { exact: true }));
        const title = await rectOf(titleBox(page));
        expect(bottom(label), '이름이 입력칸 위').toBeLessThanOrEqual(title.y);
        await expect(page.getByText('본문과 함께 수정사항 발행 시 반영')).toBeVisible();

        const box = await editorBox(page);
        await expectStyles(box, { 'border-top-color': color('adminLine', theme) }, '편집기 상자');
        const boxRect = await rectOf(box);
        const tools = await rectOf(toolbar(page));
        const tabs = await rectOf(tablist(page));
        const editor = await rectOf(page.locator('.cm-editor'));
        expectInside(tools, boxRect, '도구 모음');
        expectInside(tabs, boxRect, '보기 탭');
        expectInside(editor, boxRect, '본문 입력');
        expect(Math.max(bottom(tools), bottom(tabs)), '도구 줄이 입력 위').toBeLessThanOrEqual(
          editor.y + PX,
        );
        // 폭이 모자라면 탭이 다음 줄로 내려간다. 같은 줄이면 도구가 왼쪽, 탭이 오른쪽이다.
        const sameLine = tabs.y < bottom(tools) && tools.y < bottom(tabs);
        if (sameLine) expect(right(tools), '도구 왼쪽·탭 오른쪽').toBeLessThanOrEqual(tabs.x + PX);
        else expect(bottom(tools), '도구 다음 줄에 탭').toBeLessThanOrEqual(tabs.y + PX);

        const barBackground = await toolbar(page).evaluate((element) => {
          // 도구 모음부터 상자 직전까지 올라가며 처음 칠해진 배경.
          for (let node: Element | null = element; node; node = node.parentElement) {
            const background = getComputedStyle(node).backgroundColor;
            if (background !== 'rgba(0, 0, 0, 0)') return background;
          }
          return null;
        });
        expect(barBackground, '도구 줄 배경').toBe(color('bgSubtle', theme));

        const tabNames =
          size.width >= TABLET ? ['편집', '나란히', '미리보기'] : ['편집', '미리보기'];
        await expect(tablist(page).getByRole('tab')).toHaveText(tabNames);
        await expectStyles(
          tab(page, '편집'),
          {
            color: color('primaryText', theme),
            'border-bottom-width': '2px',
            'border-bottom-color': color('primaryText', theme),
          },
          '지금 탭',
        );
        await expectStyles(
          tab(page, '미리보기'),
          { color: color('muted', theme), 'border-bottom-color': TRANSPARENT },
          '다른 탭',
        );
        for (const item of await tablist(page).getByRole('tab').all()) {
          await expectMinHeight(item, CONTROL_SIZE, '보기 탭');
        }

        // 입력칸 자체에는 테두리가 없다: 본문에서 상자 직전까지 좌우 테두리가 0이다.
        const innerBorders = await source(page).evaluate(
          (element, boxId) => {
            const widths: string[] = [];
            for (
              let node = element as HTMLElement | null;
              node && node.dataset.testBox !== boxId;
              node = node.parentElement
            ) {
              const style = getComputedStyle(node);
              widths.push(style.borderLeftWidth, style.borderRightWidth);
            }
            return [...new Set(widths)];
          },
          await box.getAttribute('data-test-box'),
        );
        expect(innerBorders, '입력칸 테두리').toEqual(['0px']);

        if (twoColumns) {
          expect(editor.height, '본문 최소 높이').toBeGreaterThanOrEqual(TALL_BODY - PX);
        } else {
          expect(editor.height, '본문 최소 높이').toBeGreaterThanOrEqual(SHORT_BODY - PX);
          expect(editor.height, '1024 미만은 640이 아니다').toBeLessThan(TALL_BODY);
        }
      });

      test('카드·입력칸(규약 11~15): 카드 3개, 입력칸 모양·높이, 이름은 위, SEO 칸 여닫기', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'DRAFT' } },
        );
        const side = await rectOf(panel(page));

        let previousBottom = -Infinity;
        for (const name of CARD_TITLES) {
          const card = await cardOf(page, name);
          await expectStyles(
            card,
            {
              'background-color': color('surface', theme),
              'border-top-color': color('adminLine', theme),
              'box-shadow': 'none',
            },
            `카드 "${name}"`,
          );
          const rect = await rectOf(card);
          expect(Math.abs(rect.width - side.width), `카드 "${name}" 폭`).toBeLessThanOrEqual(PX);
          expect(rect.y, `카드 "${name}" 순서`).toBeGreaterThan(previousBottom);
          previousBottom = bottom(rect);
        }

        await expect(seoToggle(page)).toHaveAttribute('aria-expanded', 'false');
        await expect(page.getByLabel('SEO 제목', { exact: true })).toBeHidden();
        await expect(page.getByLabel('SEO 설명', { exact: true })).toBeHidden();
        await expectMinHeight(seoToggle(page), CONTROL_SIZE, 'SEO 버튼');
        await openSeoFields(page);

        const names = [
          '카테고리',
          '태그',
          '커버 이미지 URL',
          '요약',
          '주소(slug)',
          'SEO 제목',
          'SEO 설명',
        ];
        for (const name of names) {
          const field = panel(page).getByLabel(name, { exact: true });
          await expectStyles(
            field,
            {
              'background-color': color('surface', theme),
              'border-top-width': '1px',
              'border-top-color': color('borderStrong', theme),
              'border-top-left-radius': '8px',
            },
            `입력칸 "${name}"`,
          );
          await expectMinHeight(field, FIELD_HEIGHT, `입력칸 "${name}"`);
          const fieldRect = await rectOf(field);
          expectInside(fieldRect, side, `입력칸 "${name}"`);
          const labelRect = await rectOf(
            panel(page).locator('label').getByText(name, { exact: true }),
          );
          expect(bottom(labelRect), `"${name}" 이름이 위`).toBeLessThanOrEqual(fieldRect.y + PX);
        }
        const slug = await rectOf(panel(page).getByLabel('주소(slug)', { exact: true }));
        const slugHint = await rectOf(panel(page).getByText('비워 두면 제목으로 만듭니다.'));
        expect(slugHint.y, '안내는 입력칸 아래').toBeGreaterThanOrEqual(bottom(slug));

        await expectNoHorizontalOverflow(page, 'SEO 칸을 편 화면');
      });

      test('커버(규약 13): 없으면 점선 상자, 주소를 넣으면 16:9 미리보기와 [지우기]', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'DRAFT' } },
        );
        const card = await cardOf(page, '커버와 요약');
        const dashedBoxes = () =>
          card.evaluate(
            (element) =>
              [...element.querySelectorAll('*')].filter(
                (node) =>
                  getComputedStyle(node).borderTopStyle === 'dashed' &&
                  node.querySelector('svg[aria-hidden="true"]'),
              ).length,
          );
        const clear = page.getByRole('button', { name: '커버 지우기', exact: true });
        expect(await dashedBoxes(), '점선 상자').toBe(1);
        await expect(clear).toHaveCount(0);

        await panel(page).getByLabel('커버 이미지 URL', { exact: true }).fill(COVER_URL);

        const cover = page.getByRole('img', { name: '커버 미리보기', exact: true });
        await expect(cover).toBeVisible();
        const rect = await rectOf(cover);
        expect(rect.width / rect.height, '16:9').toBeCloseTo(16 / 9, 1);
        expect(await dashedBoxes(), '점선 상자').toBe(0);
        const pick = page.getByRole('button', { name: '이미지 선택', exact: true });
        await expectStyles(
          pick,
          {
            'background-color': color('surface', theme),
            'border-top-color': color('borderStrong', theme),
          },
          '이미지 선택(보조)',
        );
        await expect(clear).toHaveText('지우기');
        await expectStyles(clear, { 'background-color': TRANSPARENT }, '지우기(글자)');
        for (const control of [pick, clear]) {
          await expectMinHeight(control, CONTROL_SIZE, '커버 버튼');
          expect((await rectOf(control)).y, '미리보기 아래').toBeGreaterThanOrEqual(bottom(rect));
        }
        await expectNoHorizontalOverflow(page, '커버가 있는 화면');
      });

      test('상태별 화면(규약 3·6·12·14): 새 글·초안·예약 글의 표시와 넘침 없음', async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        const fixtures = { page, context, request, baseURL: baseURL! };

        await openEditor(fixtures, { size, theme, post: 'new' });
        await expectEditorStates(page, ['새 글']);
        await expectStateTag(page, '새 글', { tone: 'neutral', theme });
        await expect(workRow(page).getByRole('link', { name: '미리보기' })).toHaveCount(0);
        await expect(editorMenuButton(page)).toHaveCount(0);
        await expectNoHorizontalOverflow(page, '새 글');

        await openEditor(fixtures, { size, theme, post: { state: 'DRAFT' } });
        await expectEditorStates(page, ['초안']);
        await expectStateTag(page, '초안', { tone: 'neutral', theme });
        await expect(editorMenuButton(page)).toHaveCount(0);
        await expectNoHorizontalOverflow(page, '초안');

        await openEditor(fixtures, { size, theme, post: { state: 'SCHEDULED', withDraft: true } });
        await expectEditorStates(page, ['예약', '편집 중']);
        await expectStateTag(page, '예약', { tone: 'warning', theme });
        await expect(rowButton(page, '수정사항 저장(예약 유지)')).toBeEnabled();
        expectInside(
          await rectOf(rowButton(page, '수정사항 저장(예약 유지)')),
          await rectOf(workRow(page)),
          '긴 주 버튼',
        );
        for (const name of ['예약 변경', '주소 변경']) {
          await expectMinHeight(
            panel(page).getByRole('button', { name, exact: true }),
            CONTROL_SIZE,
            name,
          );
        }
        await expectStyles(
          panel(page).getByRole('button', { name: '주소 변경', exact: true }),
          { 'background-color': TRANSPARENT },
          '주소 변경(글자)',
        );
        await expectNoHorizontalOverflow(page, '예약 글');
      });
    });
  }
}

test.describe('관리자 글 편집: 편집기 동작 (규약 10)', () => {
  for (const size of SIZES) {
    test(`입력칸의 빈 아래쪽을 눌러도 본문에 포커스가 간다 ${sizeLabel(size)}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openEditor(
        { page, context, request, baseURL: baseURL! },
        { size, post: { state: 'DRAFT' } },
      );
      const box = await editorBox(page);
      // 상자의 아래 끝 바로 위, 가운데. 본문은 두 줄이라 이 자리는 비어 있다.
      await box.evaluate((element) => element.scrollIntoView({ block: 'end' }));
      const rect = await rectOf(box);
      await page.mouse.click(rect.x + rect.width / 2, bottom(rect) - 12);

      await expect(source(page)).toBeFocused();
      await page.keyboard.insertText('U6-EMPTY-AREA');
      await expect(source(page)).toContainText('U6-EMPTY-AREA');
    });

    test(`이미지 배치 패널이 상자에 잘리거나 화면 밖으로 나가지 않는다 ${sizeLabel(size)}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openEditor(
        { page, context, request, baseURL: baseURL! },
        { size, post: { state: 'DRAFT' } },
      );
      const trigger = toolbar(page).getByRole('button', { name: '이미지 배치', exact: true });
      await trigger.click();
      const layout = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
      await expect(layout).toBeVisible();
      await layout.evaluate((element) => element.scrollIntoView({ block: 'center' }));

      const rect = await rectOf(layout);
      expect(rect.x, '왼쪽이 화면 안').toBeGreaterThanOrEqual(0);
      expect(right(rect), '오른쪽이 화면 안').toBeLessThanOrEqual(size.width);
      const hidden = await layout.evaluate((element) => {
        const INSET = 8;
        const { left, right: end, top, bottom: low } = element.getBoundingClientRect();
        const points = [
          [left + INSET, top + INSET],
          [end - INSET, top + INSET],
          [left + INSET, low - INSET],
          [end - INSET, low - INSET],
        ] as const;
        return points.filter(([x, y]) => !element.contains(document.elementFromPoint(x, y)));
      });
      expect(hidden, '가려지거나 잘린 모서리').toEqual([]);
      await layout.getByRole('button', { name: '적용', exact: true }).click();
      await expect(source(page)).toContainText('{width=50%');
    });
  }

  for (const theme of THEMES) {
    for (const size of SIZES.filter(({ width }) => width >= TABLET)) {
      test(`나란히 보기는 가운데 1px 선으로 나뉜다 ${sizeLabel(size)} ${theme}`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'DRAFT' } },
        );
        await tab(page, '나란히').click();
        await expect(tab(page, '나란히')).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator('.prose-jblog')).toContainText('픽스처 에디터 본문입니다.');

        const box = await editorBox(page);
        const boxRect = await rectOf(box);
        const editor = await rectOf(page.locator('.cm-editor'));
        const prose = await rectOf(page.locator('.prose-jblog'));
        const center = boxRect.x + boxRect.width / 2;
        expect(right(editor), '입력은 왼쪽 반').toBeLessThanOrEqual(center + PX);
        expect(prose.x, '미리보기는 오른쪽 반').toBeGreaterThanOrEqual(center - PX);
        expectInside(prose, boxRect, '미리보기');

        const dividers = await box.evaluate((element) => {
          const { left, width, height } = element.getBoundingClientRect();
          const middle = left + width / 2;
          const MIN_SHARE = 0.5;
          const NEAR = 3;
          return [...element.querySelectorAll('*')].flatMap((node) => {
            const rect = node.getBoundingClientRect();
            if (rect.height < height * MIN_SHARE) return [];
            const style = getComputedStyle(node);
            return [
              [rect.left, style.borderLeftWidth, style.borderLeftColor] as const,
              [rect.right, style.borderRightWidth, style.borderRightColor] as const,
            ]
              .filter(([x, line]) => line !== '0px' && Math.abs(x - middle) <= NEAR)
              .map(([, line, lineColor]) => `${line} ${lineColor}`);
          });
        });
        expect(dividers, '가운데 선').toEqual([`1px ${color('adminLine', theme)}`]);
        await expectNoHorizontalOverflow(page, '나란히 보기');
      });
    }
  }

  for (const theme of THEMES) {
    for (const size of SIZES) {
      test(`프로젝트 편집 화면도 같은 편집기 상자를 쓴다 ${sizeLabel(size)} ${theme}`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openAdminScreen(
          'project-editor',
          { page, context, request, baseURL: baseURL! },
          { size, theme },
        );

        const box = await editorBox(page);
        await expectStyles(box, { 'border-top-color': color('adminLine', theme) }, '편집기 상자');
        await expect(tablist(page).getByRole('tab').first()).toHaveText('편집');
        await expectStyles(
          tab(page, '편집'),
          { color: color('primaryText', theme), 'border-bottom-width': '2px' },
          '지금 탭',
        );
        const minimum = size.width >= LAPTOP ? TALL_BODY : SHORT_BODY;
        await expectMinHeight(page.locator('.cm-editor'), minimum - 1, '본문');
        await expectNoHorizontalOverflow(page, '프로젝트 편집');
      });
    }
  }
});

test.describe('관리자 글 편집: ⋯ 메뉴 (규약 6)', () => {
  test('항목은 작업본 폐기·비공개로 전환이고 글자는 위험 색이다(두 테마)', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    for (const theme of THEMES) {
      await openEditor(
        { page, context, request, baseURL: baseURL! },
        { size: SIZES[0], theme, post: { state: 'PUBLISHED', withDraft: true } },
      );
      const menu = await openEditorMenu(page);
      await expect(menu.getByRole('menuitem')).toHaveText([DISCARD, UNPUBLISH]);
      for (const name of [DISCARD, UNPUBLISH]) {
        await expectStyles(
          editorMenuItem(page, name),
          { color: rgb(STATUS_COLORS.danger[theme][1]) },
          `${name} ${theme}`,
        );
      }
    }
  });

  test('작업본이 없으면 "작업본 폐기"는 꺼져 있고 눌러도 확인창이 없다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await openEditor(
      { page, context, request, baseURL: baseURL! },
      { size: SIZES[0], post: { state: 'PUBLISHED' } },
    );
    await openEditorMenu(page);

    await expect(editorMenuItem(page, DISCARD)).toHaveAttribute('aria-disabled', 'true');
    await expect(editorMenuItem(page, UNPUBLISH)).not.toHaveAttribute('aria-disabled', 'true');
    await editorMenuItem(page, DISCARD).click({ force: true });

    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('키보드로 열고 고른 뒤 확인창을 Esc로 닫으면 요청 없이 ⋯ 버튼으로 돌아온다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await openEditor(
      { page, context, request, baseURL: baseURL! },
      { size: SIZES[0], post: { state: 'PUBLISHED', withDraft: true } },
    );
    const changes: string[] = [];
    page.on('request', (sent) => {
      if (sent.method() !== 'GET' && new URL(sent.url()).pathname.startsWith('/api/admin/posts')) {
        changes.push(`${sent.method()} ${sent.url()}`);
      }
    });

    await editorMenuButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(editorMenuItem(page, DISCARD)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editorMenu(page)).toHaveCount(0);
    await expect(editorMenuButton(page)).toBeFocused();

    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(editorMenuItem(page, UNPUBLISH)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: '글을 비공개로 바꿀까요?' })).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editorMenuButton(page)).toBeFocused();
    expect(changes).toEqual([]);
  });

  test('작업본 폐기 확인창을 [취소]로 닫아도 ⋯ 버튼으로 돌아온다', async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    await openEditor(
      { page, context, request, baseURL: baseURL! },
      { size: SIZES[0], post: { state: 'PUBLISHED', withDraft: true } },
    );

    await chooseEditorAction(page, DISCARD);
    await page.getByRole('dialog').getByRole('button', { name: '취소' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(editorMenuButton(page)).toBeFocused();
  });

  for (const size of SIZES) {
    test(`메뉴가 화면 안에 열린다 ${sizeLabel(size)}`, async ({
      page,
      context,
      request,
      baseURL,
    }) => {
      await openEditor(
        { page, context, request, baseURL: baseURL! },
        { size, post: { state: 'SCHEDULED', withDraft: true } },
      );
      const rect = await rectOf(await openEditorMenu(page));

      expect(rect.x, '왼쪽').toBeGreaterThanOrEqual(0);
      expect(rect.y, '위쪽').toBeGreaterThanOrEqual(0);
      expect(right(rect), '오른쪽').toBeLessThanOrEqual(size.width);
      expect(bottom(rect), '아래쪽').toBeLessThanOrEqual(size.height);
    });
  }
});

test.describe('관리자 글 편집: 접근성(axe)', () => {
  for (const theme of THEMES) {
    for (const size of [SIZES[0], SIZES[3]]) {
      test(`예약 글: SEO 칸을 편 화면·나란히(또는 미리보기) 보기·열린 ⋯ 메뉴에 serious·critical 위반이 없다 ${sizeLabel(size)} ${theme}`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: { state: 'SCHEDULED', withDraft: true } },
        );
        await openSeoFields(page);
        expect(await blockingViolations(page), 'SEO 칸을 편 화면').toEqual([]);

        await tab(page, size.width >= TABLET ? '나란히' : '미리보기').click();
        await expect(page.locator('.prose-jblog')).toContainText('작업본에만 있는 문단입니다.');
        expect(await blockingViolations(page), '미리보기가 있는 화면').toEqual([]);

        await openEditorMenu(page);
        expect(await blockingViolations(page), '열린 ⋯ 메뉴').toEqual([]);
      });

      test(`새 글 화면에 serious·critical 위반이 없다 ${sizeLabel(size)} ${theme}`, async ({
        page,
        context,
        request,
        baseURL,
      }) => {
        await openEditor(
          { page, context, request, baseURL: baseURL! },
          { size, theme, post: 'new' },
        );

        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  }
});
