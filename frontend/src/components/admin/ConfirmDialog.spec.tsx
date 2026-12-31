import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { polyfillDialog } from '../../../test/admin/browser-mocks';
import { ConfirmDialog } from './ConfirmDialog';

function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        열기
      </button>
      {open ? (
        <ConfirmDialog
          title="확인창 제목"
          description="설명"
          onConfirm={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

describe('ConfirmDialog 포커스 복귀', () => {
  beforeEach(() => {
    polyfillDialog();
  });

  it('[취소]로 닫히면 포커스가 확인창을 연 요소로 돌아온다', async () => {
    const actor = userEvent.setup();
    render(<Opener />);

    await actor.click(screen.getByRole('button', { name: '열기' }));
    await actor.click(await screen.findByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: '열기' })).toHaveFocus();
  });

  it('[확인]으로 닫혀도 포커스가 확인창을 연 요소로 돌아온다', async () => {
    const actor = userEvent.setup();
    render(<Opener />);

    await actor.click(screen.getByRole('button', { name: '열기' }));
    await actor.click(await screen.findByRole('button', { name: '확인' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: '열기' })).toHaveFocus();
  });
});

describe('ConfirmDialog 버튼 모양 (M4-U9b 규약 1·2)', () => {
  beforeEach(() => {
    polyfillDialog();
  });

  it('취소가 먼저이고 확인이 뒤에 온다(순서·글자는 그대로)', async () => {
    const actor = userEvent.setup();
    render(<Opener />);

    await actor.click(screen.getByRole('button', { name: '열기' }));

    const names = (await screen.findAllByRole('button'))
      .map((button) => button.textContent)
      .filter((text) => text === '취소' || text === '확인');
    expect(names).toEqual(['취소', '확인']);
  });

  it('[취소]는 글자 버튼(배경 없음·테두리 없음), [확인]은 primary(bg-primary-strong)이며 둘 다 최소 높이 44·rounded-admin-control이다', async () => {
    const actor = userEvent.setup();
    render(<Opener />);

    await actor.click(screen.getByRole('button', { name: '열기' }));

    const cancel = await screen.findByRole('button', { name: '취소' });
    const confirm = screen.getByRole('button', { name: '확인' });
    expect(cancel.className).toMatch(/\bbg-transparent\b/);
    expect(cancel.className).not.toMatch(/\bborder\b/);
    expect(confirm.className).toMatch(/\bbg-primary-strong\b/);
    for (const button of [cancel, confirm]) {
      expect(button.className).toMatch(/\bmin-h-11\b/);
      expect(button.className).toMatch(/\brounded-admin-control\b/);
    }
  });

  it('확인 버튼은 위험색으로 바꾸지 않는다(되돌릴 수 없는 작업의 확인창도 지금 규칙 그대로)', async () => {
    const actor = userEvent.setup();
    render(<Opener />);

    await actor.click(screen.getByRole('button', { name: '열기' }));

    const confirm = await screen.findByRole('button', { name: '확인' });
    expect(confirm.className).not.toMatch(/status-danger/);
    expect(confirm).toHaveAttribute('type', 'button');
  });

  it('취소는 비활성이 아닌 첫 버튼이다(취소가 첫 포커스를 받는 규칙은 e2e/admin-dialogs.spec.ts가 본다)', async () => {
    const actor = userEvent.setup();
    render(<Opener />);

    await actor.click(screen.getByRole('button', { name: '열기' }));

    const dialog = await screen.findByRole('dialog');
    const first = dialog.querySelector('button');
    expect(first).toHaveTextContent('취소');
    expect(first).toBeEnabled();
  });
});
