import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { EMPTY_FIELDS, type EditorFields } from '../lib/editor-fields';

/**
 * M3-12b1 ① 선작성: 강제 발행 확인창 ForcePublishDialog 단독 (지시서 동작 규약 9·4·10).
 * - 제목 "공개본이 바뀌었습니다", 설명 "작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다."
 * - 비교: server(최신 공개본) → mine(내 작업본). 버튼 [그래도 발행] / [취소]. Esc = [취소].
 * - retried면 "그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요."를 role="alert"로 보인다.
 */

interface Props {
  server: EditorFields;
  mine: EditorFields;
  retried: boolean;
  onForcePublish(): void;
  onCancel(): void;
}

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './ForcePublishDialog';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    ForcePublishDialog?: ComponentType<Props>;
  };
  if (!loaded.ForcePublishDialog) throw new Error('ForcePublishDialog가 없다');
  return loaded.ForcePublishDialog;
}

const TITLE = '공개본이 바뀌었습니다';
const DESCRIPTION =
  '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다.';
const RETRIED_TEXT = '그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요.';

const fields = (overrides: Partial<EditorFields> = {}): EditorFields => ({
  ...EMPTY_FIELDS,
  title: '글 제목',
  slug: 'a-post',
  contentMd: '본문',
  ...overrides,
});

async function renderDialog(overrides: Partial<Props> = {}) {
  const Dialog = await loadDialog();
  const handlers = { onForcePublish: vi.fn(), onCancel: vi.fn() };
  render(
    <Dialog
      server={fields({ title: '최신 공개본 제목', contentMd: '같은 줄\n공개본 줄' })}
      mine={fields({ title: '내 작업본 제목', contentMd: '같은 줄\n작업본 줄' })}
      retried={false}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

const dialog = () => screen.getByRole('dialog', { name: TITLE });

function pressEscape(element: HTMLElement) {
  act(() => {
    element.dispatchEvent(new Event('cancel', { cancelable: true }));
    (element as HTMLDialogElement).close();
  });
}

beforeEach(() => {
  polyfillDialog();
});

describe('강제 발행 확인창 (규약 9)', () => {
  it('모달 dialog의 이름이 제목이고 설명 문구가 정확히 보인다', async () => {
    await renderDialog();

    expect(dialog()).toHaveAttribute('open');
    expect(within(dialog()).getByText(DESCRIPTION)).toBeInTheDocument();
  });

  it('버튼은 [그래도 발행]·[취소]뿐이다(내 버전 적용·서버 버전 불러오기 없음)', async () => {
    await renderDialog();

    const names = within(dialog())
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(names.sort()).toEqual(['그래도 발행', '취소']);
  });

  it('비교 보기: 최신 공개본(서버) → 내 작업본. 본문 줄에 "- "·"+ " 표시와 필드 목록이 있다', async () => {
    await renderDialog();

    const region = within(dialog()).getByRole('region', { name: '변경 비교' });
    const pre = region.querySelector('pre')!;
    expect(pre.textContent).toContain('- 공개본 줄');
    expect(pre.textContent).toContain('+ 작업본 줄');
    const text = (region.textContent ?? '').replace(/\s+/g, ' ');
    expect(text).toMatch(/제목:?\s*최신 공개본 제목\s*→\s*내 작업본 제목/);
  });

  it('[그래도 발행] → onForcePublish 한 번', async () => {
    const handlers = await renderDialog();

    await userEvent.click(screen.getByRole('button', { name: '그래도 발행' }));

    expect(handlers.onForcePublish).toHaveBeenCalledTimes(1);
    expect(handlers.onCancel).not.toHaveBeenCalled();
  });

  it('[취소] → onCancel 한 번, 발행하지 않는다', async () => {
    const handlers = await renderDialog();

    await userEvent.click(screen.getByRole('button', { name: '취소' }));

    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(handlers.onForcePublish).not.toHaveBeenCalled();
  });

  it('Esc는 [취소]와 같다(onCancel, 발행 없음)', async () => {
    const handlers = await renderDialog();

    pressEscape(dialog());

    expect(handlers.onCancel).toHaveBeenCalled();
    expect(handlers.onForcePublish).not.toHaveBeenCalled();
  });
});

describe('재확인 (retried, 규약 9)', () => {
  it('처음에는 "그사이 공개본이 또 바뀌었습니다" 안내가 없다', async () => {
    await renderDialog({ retried: false });

    expect(screen.queryByText(RETRIED_TEXT)).toBeNull();
  });

  it('retried면 "그사이 공개본이 또 바뀌었습니다. 다시 확인해 주세요."를 role="alert"로 보인다', async () => {
    await renderDialog({ retried: true });

    expect(within(dialog()).getByRole('alert')).toHaveTextContent(RETRIED_TEXT);
  });

  it('retried여도 [그래도 발행]을 누르기 전에는 발행하지 않는다', async () => {
    const handlers = await renderDialog({ retried: true });

    expect(handlers.onForcePublish).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '그래도 발행' }));
    expect(handlers.onForcePublish).toHaveBeenCalledTimes(1);
  });
});
