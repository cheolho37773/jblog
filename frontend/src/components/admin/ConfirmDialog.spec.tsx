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
