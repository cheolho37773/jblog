import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { EMPTY_FIELDS, type EditorFields } from '../lib/editor-fields';

/**
 * M3-12b2 ① 선작성: 강제 확인창 ForcePublishDialog의 비공개용 문구 (지시서 동작 규약 8, 인터페이스 `action?: 'publish' | 'unpublish'`).
 * - action='unpublish': 제목 "공개본이 바뀌었습니다", 설명 "작업본을 만든 뒤 공개된 글이 바뀌었습니다. 비공개로 바꾸면 아래 공개본 대신 내 작업본이 초안 본문이 됩니다.", 버튼 [그래도 비공개]·[취소].
 * - 기본(action 생략·'publish')은 M3-12b1의 발행 문구 그대로다(회귀).
 */

interface Props {
  server: EditorFields;
  mine: EditorFields;
  retried: boolean;
  action?: 'publish' | 'unpublish';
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
const PUBLISH_DESCRIPTION =
  '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 발행하면 아래 공개본이 내 작업본으로 바뀝니다.';
const UNPUBLISH_DESCRIPTION =
  '작업본을 만든 뒤 공개된 글이 바뀌었습니다. 비공개로 바꾸면 아래 공개본 대신 내 작업본이 초안 본문이 됩니다.';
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
const buttonNames = () =>
  within(dialog())
    .getAllByRole('button')
    .map((button) => button.textContent?.trim())
    .sort();

beforeEach(() => {
  polyfillDialog();
});

describe("action='unpublish' (규약 8)", () => {
  it('제목은 같고 설명이 비공개 문구다', async () => {
    await renderDialog({ action: 'unpublish' });

    expect(within(dialog()).getByText(UNPUBLISH_DESCRIPTION)).toBeInTheDocument();
    expect(within(dialog()).queryByText(PUBLISH_DESCRIPTION)).toBeNull();
  });

  it('버튼은 [그래도 비공개]·[취소]뿐이다([그래도 발행] 없음)', async () => {
    await renderDialog({ action: 'unpublish' });

    expect(buttonNames()).toEqual(['그래도 비공개', '취소']);
  });

  it('[그래도 비공개] → onForcePublish 한 번(취소 아님)', async () => {
    const handlers = await renderDialog({ action: 'unpublish' });

    await userEvent.click(screen.getByRole('button', { name: '그래도 비공개' }));

    expect(handlers.onForcePublish).toHaveBeenCalledTimes(1);
    expect(handlers.onCancel).not.toHaveBeenCalled();
  });

  it('[취소]·Esc → onCancel, 강제 요청 없음', async () => {
    const handlers = await renderDialog({ action: 'unpublish' });

    await userEvent.click(screen.getByRole('button', { name: '취소' }));
    act(() => {
      dialog().dispatchEvent(new Event('cancel', { cancelable: true }));
      (dialog() as HTMLDialogElement).close();
    });

    expect(handlers.onCancel).toHaveBeenCalled();
    expect(handlers.onForcePublish).not.toHaveBeenCalled();
  });

  it('비교는 최신 공개본(서버) → 내 작업본이다', async () => {
    await renderDialog({ action: 'unpublish' });

    const region = within(dialog()).getByRole('region', { name: '변경 비교' });
    expect(region.querySelector('pre')!.textContent).toContain('- 공개본 줄');
    expect(region.querySelector('pre')!.textContent).toContain('+ 작업본 줄');
  });

  it('retried면 재확인 안내를 role="alert"로 보이고, 아니면 보이지 않는다', async () => {
    await renderDialog({ action: 'unpublish', retried: true });

    expect(within(dialog()).getByRole('alert')).toHaveTextContent(RETRIED_TEXT);
  });

  it('첫 확인에는 재확인 안내가 없다', async () => {
    await renderDialog({ action: 'unpublish', retried: false });

    expect(screen.queryByText(RETRIED_TEXT)).toBeNull();
  });
});

describe('기본·action="publish" (회귀)', () => {
  it.each([
    ['action 생략', {}],
    ["action='publish'", { action: 'publish' as const }],
  ])('%s: 발행 설명과 [그래도 발행]이 그대로다', async (_name, extra) => {
    await renderDialog(extra);

    expect(within(dialog()).getByText(PUBLISH_DESCRIPTION)).toBeInTheDocument();
    expect(buttonNames()).toEqual(['그래도 발행', '취소']);
  });
});
