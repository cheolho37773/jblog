import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { pressEscape } from '../../../../test/admin/editor-env';

/**
 * M3-12b2 ① 선작성: 작업본이 있는 글의 비공개 확인창 UnpublishDialog 단독 (지시서 동작 규약 7·9·10).
 * - dialog "글을 비공개로 바꿀까요?", radiogroup "작업본 처리": [작업본을 본문에 합치고 비공개] / [작업본을 버리고 비공개].
 * - 기본 선택 없음. 고르기 전에는 [비공개로 전환]이 비활성이라 onConfirm이 나가지 않는다.
 * - 고른 뒤 [비공개로 전환] → onConfirm('merge' | 'discard'). [취소]·Esc → onCancel.
 * - 열릴 때 첫 라디오에 포커스, 닫히면 연 버튼으로 포커스가 돌아간다(useFocusReturn).
 * 비활성 이유 문구는 정확한 글이 정해지지 않아 여기서는 보지 않는다(인계 노트 가정).
 */

interface Props {
  onConfirm(choice: 'merge' | 'discard'): void;
  onCancel(): void;
}

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './UnpublishDialog';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    UnpublishDialog?: ComponentType<Props>;
  };
  if (!loaded.UnpublishDialog) throw new Error('UnpublishDialog가 없다');
  return loaded.UnpublishDialog;
}

const TITLE = '글을 비공개로 바꿀까요?';
const MERGE = '작업본을 본문에 합치고 비공개';
const DISCARD = '작업본을 버리고 비공개';

async function renderDialog() {
  const Dialog = await loadDialog();
  const handlers = { onConfirm: vi.fn(), onCancel: vi.fn() };
  render(<Dialog {...handlers} />);
  return handlers;
}

const dialog = () => screen.getByRole('dialog', { name: TITLE });
const confirmButton = () => within(dialog()).getByRole('button', { name: '비공개로 전환' });
const radio = (name: string) => within(dialog()).getByRole('radio', { name });

beforeEach(() => {
  polyfillDialog();
});

describe('구성 (규약 7·10)', () => {
  it('이름이 "작업본 처리"인 radiogroup에 라디오 둘이 있고 아무것도 선택돼 있지 않다', async () => {
    await renderDialog();

    const group = within(dialog()).getByRole('radiogroup', { name: '작업본 처리' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(radio(MERGE)).not.toBeChecked();
    expect(radio(DISCARD)).not.toBeChecked();
  });

  it('고르기 전에는 [비공개로 전환]이 비활성이고 눌러도 onConfirm이 나가지 않는다', async () => {
    const handlers = await renderDialog();

    expect(confirmButton()).toBeDisabled();
    await userEvent.click(confirmButton());

    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });

  it('열리면 첫 라디오에 포커스가 있다', async () => {
    await renderDialog();

    expect(radio(MERGE)).toHaveFocus();
  });
});

describe('선택과 확인', () => {
  it('합침을 고르면 [비공개로 전환]이 켜지고 onConfirm("merge") 한 번', async () => {
    const handlers = await renderDialog();

    await userEvent.click(radio(MERGE));
    expect(confirmButton()).toBeEnabled();
    await userEvent.click(confirmButton());

    expect(handlers.onConfirm).toHaveBeenCalledTimes(1);
    expect(handlers.onConfirm).toHaveBeenCalledWith('merge');
  });

  it('버림을 고르면 onConfirm("discard") 한 번', async () => {
    const handlers = await renderDialog();

    await userEvent.click(radio(DISCARD));
    await userEvent.click(confirmButton());

    expect(handlers.onConfirm).toHaveBeenCalledTimes(1);
    expect(handlers.onConfirm).toHaveBeenCalledWith('discard');
  });

  it('합침을 골랐다가 버림으로 바꾸면 마지막 선택(discard)으로 확인한다', async () => {
    const handlers = await renderDialog();

    await userEvent.click(radio(MERGE));
    await userEvent.click(radio(DISCARD));
    expect(radio(MERGE)).not.toBeChecked();
    expect(radio(DISCARD)).toBeChecked();
    await userEvent.click(confirmButton());

    expect(handlers.onConfirm).toHaveBeenCalledWith('discard');
  });

  it('[취소] → onCancel 한 번, 확인하지 않는다(선택했어도)', async () => {
    const handlers = await renderDialog();

    await userEvent.click(radio(DISCARD));
    await userEvent.click(within(dialog()).getByRole('button', { name: '취소' }));

    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });

  it('Esc는 [취소]와 같다', async () => {
    const handlers = await renderDialog();

    pressEscape(dialog());

    expect(handlers.onCancel).toHaveBeenCalled();
    expect(handlers.onConfirm).not.toHaveBeenCalled();
  });
});

describe('포커스 복귀 (규약 10)', () => {
  function Host({ Dialog }: { Dialog: ComponentType<Props> }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          열기
        </button>
        {open && <Dialog onConfirm={vi.fn()} onCancel={() => setOpen(false)} />}
      </>
    );
  }

  it('닫히면 연 버튼으로 포커스가 돌아간다', async () => {
    render(<Host Dialog={await loadDialog()} />);
    const opener = screen.getByRole('button', { name: '열기' });
    await userEvent.click(opener);
    expect(screen.getByRole('dialog', { name: TITLE })).toBeInTheDocument();

    await userEvent.click(within(dialog()).getByRole('button', { name: '취소' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});
