import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { ScheduleChangeDialog } from './ScheduleChangeDialog';

/**
 * M3-12b2 Codex r1 재현: 입력을 바꾸지 않아도 시간이 지나 예약 시각이 과거가 되면
 * (1) [변경] 비활성 + 안내, (2) 재평가 전에 눌러도 요청 없음 + 안내 (지시서 규약 6 보충).
 */

const FUTURE_HINT = '지금보다 뒤의 시각을 고르세요.';
const START = new Date('2026-12-05T10:00:30.000Z');
const MINUTE_MS = 60_000;
// 주기 재평가가 돌 만큼 충분히 길게(재평가 주기는 구현이 정한다).
const LONG_ENOUGH_MS = 2 * MINUTE_MS;

const pad = (value: number) => String(value).padStart(2, '0');
const localValueOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const dialog = () => screen.getByRole('dialog', { name: '예약 시각 변경' });
const submit = () => within(dialog()).getByRole('button', { name: '변경' });

function renderWithNearFutureTime() {
  const onSubmit = vi.fn();
  render(
    <ScheduleChangeDialog
      currentPublishedAt={new Date(START.getTime() + 20 * MINUTE_MS).toISOString()}
      pending={false}
      invalid={false}
      onSubmit={onSubmit}
      onCancel={vi.fn()}
    />,
  );
  // 입력은 5분 뒤로 한 번만 바꾸고, 이후에는 건드리지 않는다.
  const nearFuture = new Date(START.getTime() + 5 * MINUTE_MS);
  fireEvent.change(within(dialog()).getByLabelText('예약 시각'), {
    target: { value: localValueOf(nearFuture) },
  });
  return { onSubmit, passed: new Date(nearFuture.getTime() + MINUTE_MS) };
}

beforeEach(() => {
  polyfillDialog();
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('예약 시각 변경 확인창: 시간 경과 재검사', () => {
  it('입력 변경 없이 시각이 지나면 주기 재평가로 [변경]이 비활성이고 안내가 보인다', async () => {
    renderWithNearFutureTime();
    expect(submit()).toBeEnabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * MINUTE_MS + LONG_ENOUGH_MS);
    });

    expect(submit()).toBeDisabled();
    expect(within(dialog()).getByText(FUTURE_HINT)).toBeInTheDocument();
  });

  it('재평가 전에 시각이 지났어도 [변경]을 누르면 onSubmit 0회이고 안내가 보인다', () => {
    const { onSubmit, passed } = renderWithNearFutureTime();
    // 타이머는 돌리지 않고 시계만 옮긴다(재평가가 아직 일어나지 않은 상태).
    vi.setSystemTime(new Date(passed.getTime() + MINUTE_MS));

    fireEvent.click(submit());

    expect(onSubmit).not.toHaveBeenCalled();
    expect(within(dialog()).getByText(FUTURE_HINT)).toBeInTheDocument();
  });
});
