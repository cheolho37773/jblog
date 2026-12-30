import { expect, type Locator, type Page } from '@playwright/test';

// 글 에디터의 작업 줄·⋯ 메뉴·SEO 칸을 다루는 공통 도구 (M4-U6 규약 2·3·6·15).
// 단위 시험은 test/admin/post-editor-harness.tsx의 같은 이름 도구를 쓴다.

const EDITOR_MENU = { name: '글 작업 더 보기', exact: true } as const;
const STATE_TEXTS = ['새 글', '초안', '발행', '예약', '편집 중'];

/** 맨 위 작업 줄(상태 표시·저장 안내·버튼). */
export const workRow = (page: Page): Locator =>
  page.getByRole('group', { name: '글 작업', exact: true });

export const editorMenuButton = (page: Page): Locator =>
  workRow(page).getByRole('button', EDITOR_MENU);

/** 열린 ⋯ 메뉴. body로 portal되므로 작업 줄 안이 아니라 페이지에서 찾는다. */
export const editorMenu = (page: Page): Locator => page.getByRole('menu', EDITOR_MENU);

export const editorMenuItem = (page: Page, name: string): Locator =>
  editorMenu(page).getByRole('menuitem', { name, exact: true });

/**
 * ⋯ 메뉴를 연다. 본문을 고친 뒤에는 작업 줄이 화면 밖일 수 있어 먼저 스크롤하고 끝난 뒤 누른다
 * (click의 자동 스크롤에 맡기면 늦게 온 scroll 이벤트가 방금 연 메뉴를 닫는다).
 */
export async function openEditorMenu(page: Page): Promise<Locator> {
  await editorMenuButton(page).scrollIntoViewIfNeeded();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await editorMenuButton(page).click();
  await expect(editorMenu(page)).toBeVisible();
  return editorMenu(page);
}

/** ⋯ 메뉴에서 항목을 골라 누른다(마우스). */
export async function chooseEditorAction(page: Page, name: string) {
  await openEditorMenu(page);
  await editorMenuItem(page, name).click();
}

/** 작업 줄의 상태 표시 글자(순서대로). 같은 글자를 쓰는 버튼·링크·저장 안내는 뺀다. */
export async function expectEditorStates(page: Page, expected: string[]) {
  await expect
    .poll(
      () =>
        workRow(page).evaluateAll(
          (rows, texts) =>
            rows.flatMap((row) =>
              [...row.querySelectorAll('*')]
                .filter((element) => !element.closest('button, a, [aria-live]'))
                .map((element) =>
                  [...element.childNodes]
                    .filter((node) => node.nodeType === Node.TEXT_NODE)
                    .map((node) => node.textContent ?? '')
                    .join('')
                    .trim(),
                )
                .filter((text) => texts.includes(text)),
            ),
          STATE_TEXTS,
        ),
      { message: '작업 줄의 상태 표시' },
    )
    .toEqual(expected);
}

export const seoToggle = (page: Page): Locator =>
  page.getByRole('button', { name: 'SEO 제목과 설명', exact: true });

/** 접혀 있는 SEO 칸을 편다(처음에는 닫혀 있다). */
export async function openSeoFields(page: Page) {
  if ((await seoToggle(page).getAttribute('aria-expanded')) !== 'true') {
    await seoToggle(page).click();
  }
  await expect(seoToggle(page)).toHaveAttribute('aria-expanded', 'true');
}
