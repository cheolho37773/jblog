import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { pressEscape } from '../../../../test/admin/editor-env';

/**
 * M3-12b2 ① 선작성: 예약 시각 변경 확인창 ScheduleChangeDialog 단독 (지시서 동작 규약 6·10).
 * - dialog "예약 시각 변경", datetime-local "예약 시각": 지금 예약 시각을 브라우저 지역 시각으로 채워 열린다.
 * - 미래가 아니면 [변경] 비활성 + "지금보다 뒤의 시각을 고르세요.". [변경] → onSubmit(ISO 문자열).
 * - invalid(서버 400)면 같은 안내를 확인창 안 role="alert"로 보인다. pending이면 [변경] 비활성.
 * - [취소]·Esc → onCancel. 열릴 때 입력에 포커스, 닫히면 연 버튼으로.
 */

interface Props {
  currentPublishedAt: string;
  pending: boolean;
  invalid: boolean;
  onSubmit(publishedAt: string): void;
  onCancel(): void;
}

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './ScheduleChangeDialog';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    ScheduleChangeDialog?: ComponentType<Props>;
  };
  if (!loaded.ScheduleChangeDialog) throw new Error('ScheduleChangeDialog가 없다');
  return loaded.ScheduleChangeDialog;
}

const TITLE = '예약 시각 변경';
const FUTURE_HINT = '지금보다 뒤의 시각을 고르세요.';
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (value: number) => String(value).padStart(2, '0');
/** datetime-local 값(브라우저 지역 시각, 분 단위). 구현의 변환과 같은 규칙으로 기대값을 만든다. */
const localValueOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
const daysFromNow = (days: number) => {
  const date = new Date(Date.now() + days * DAY_MS);
  date.setSeconds(0, 0);
  return date;
};

async function renderDialog(overrides: Partial<Props> = {}) {
  const Dialog = await loadDialog();
  const handlers = { onSubmit: vi.fn(), onCancel: vi.fn() };
  render(
    <Dialog
      currentPublishedAt={daysFromNow(20).toISOString()}
      pending={false}
      invalid={false}
      {...handlers}
      {...overrides}
    />,
  );
  return handlers;
}

const dialog = () => screen.getByRole('dialog', { name: TITLE });
const input = () => within(dialog()).getByLabelText('예약 시각') as HTMLInputElement;
const submit = () => within(dialog()).getByRole('button', { name: '변경' });
const setTime = (value: string) => fireEvent.change(input(), { target: { value } });

beforeEach(() => {
  polyfillDialog();
});

describe('열림·입력 (규약 6)', () => {
  it('예약 시각 입력(datetime-local)이 지금 예약 시각의 지역 시각으로 채워지고 포커스가 있다', async () => {
    const at = daysFromNow(20);
    await renderDialog({ currentPublishedAt: at.toISOString() });

    expect(input().type).toBe('datetime-local');
    expect(input()).toHaveValue(localValueOf(at));
    expect(input()).toHaveFocus();
  });

  it('미래 시각이면 [변경]이 켜지고 안내가 없다', async () => {
    await renderDialog();

    expect(submit()).toBeEnabled();
    expect(within(dialog()).queryByText(FUTURE_HINT)).toBeNull();
  });

  it('[변경] → onSubmit(입력 시각의 ISO 문자열) 한 번', async () => {
    const handlers = await renderDialog();
    const next = daysFromNow(40);

    setTime(localValueOf(next));
    await userEvent.click(submit());

    expect(handlers.onSubmit).toHaveBeenCalledTimes(1);
    expect(handlers.onSubmit).toHaveBeenCalledWith(next.toISOString());
  });

  it.each([
    ['어제', -1],
    ['한 시간 전', -1 / 24],
  ])(
    '과거(%s)를 고르면 [변경]이 비활성이고 안내가 보이며 요청이 나가지 않는다',
    async (_name, days) => {
      const handlers = await renderDialog();

      setTime(localValueOf(daysFromNow(days)));

      expect(submit()).toBeDisabled();
      expect(within(dialog()).getByText(FUTURE_HINT)).toBeInTheDocument();
      await userEvent.click(submit());
      expect(handlers.onSubmit).not.toHaveBeenCalled();
    },
  );

  it('입력을 비우면 [변경]이 비활성이다', async () => {
    const handlers = await renderDialog();

    setTime('');

    expect(submit()).toBeDisabled();
    await userEvent.click(submit());
    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });

  it('열 때 예약 시각이 이미 지났다면(과거 값) [변경]이 비활성이고 안내가 보인다', async () => {
    await renderDialog({ currentPublishedAt: daysFromNow(-2).toISOString() });

    expect(submit()).toBeDisabled();
    expect(within(dialog()).getByText(FUTURE_HINT)).toBeInTheDocument();
  });

  it('요청 중(pending)에는 [변경]이 비활성이다', async () => {
    const handlers = await renderDialog({ pending: true });

    expect(submit()).toBeDisabled();
    await userEvent.click(submit());

    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });
});

describe('서버 거부 (규약 6)', () => {
  it('invalid(400)면 같은 안내를 확인창 안 role="alert"로 보인다', async () => {
    await renderDialog({ invalid: true });

    expect(within(dialog()).getByRole('alert')).toHaveTextContent(FUTURE_HINT);
  });

  it('invalid가 아니면 alert가 없다', async () => {
    await renderDialog();

    expect(within(dialog()).queryByRole('alert')).toBeNull();
  });
});

describe('닫기·포커스 복귀 (규약 10)', () => {
  it('[취소] → onCancel 한 번, 제출하지 않는다', async () => {
    const handlers = await renderDialog();

    await userEvent.click(within(dialog()).getByRole('button', { name: '취소' }));

    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });

  it('Esc는 [취소]와 같다', async () => {
    const handlers = await renderDialog();

    pressEscape(dialog());

    expect(handlers.onCancel).toHaveBeenCalled();
    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });

  it('닫히면 연 버튼으로 포커스가 돌아간다', async () => {
    const Dialog = await loadDialog();
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            열기
          </button>
          {open && (
            <Dialog
              currentPublishedAt={daysFromNow(20).toISOString()}
              pending={false}
              invalid={false}
              onSubmit={vi.fn()}
              onCancel={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    render(<Host />);
    const opener = screen.getByRole('button', { name: '열기' });
    await userEvent.click(opener);

    await userEvent.click(within(dialog()).getByRole('button', { name: '취소' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});
