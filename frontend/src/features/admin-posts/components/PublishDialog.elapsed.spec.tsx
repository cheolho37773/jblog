import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { PublishDialog } from './PublishDialog';

/**
 * M3-12b2 Codex r1 점검: 발행 확인창의 예약 발행도 시간이 지난 시각으로 제출되면 안 된다.
 * 확인을 누르는 순간 다시 검사하므로 회귀 테스트로 둔다. 비활성·안내 갱신은 구현이 정한다.
 */

const START = new Date('2026-12-05T10:00:30.000Z');
const MINUTE_MS = 60_000;
const PAST_MESSAGE = '예약 시각은 지금보다 뒤여야 합니다.';

const pad = (value: number) => String(value).padStart(2, '0');
const localValueOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const dialog = () => screen.getByRole('dialog', { name: '글을 발행할까요?' });

beforeEach(() => {
  polyfillDialog();
  vi.useFakeTimers({ now: START });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('발행 확인창 예약: 시간 경과 재검사', () => {
  it('예약 시각을 고른 뒤 입력 변경 없이 그 시각이 지나면 [확인]해도 onPublish 0회이고 안내가 보인다', async () => {
    const onPublish = vi.fn();
    render(<PublishDialog onPublish={onPublish} onCancel={vi.fn()} />);
    fireEvent.click(within(dialog()).getByRole('radio', { name: '예약' }));
    const nearFuture = new Date(START.getTime() + 5 * MINUTE_MS);
    fireEvent.change(within(dialog()).getByLabelText('예약 시각'), {
      target: { value: localValueOf(nearFuture) },
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * MINUTE_MS);
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: '확인' }));

    expect(onPublish).not.toHaveBeenCalled();
    expect(within(dialog()).getByRole('alert')).toHaveTextContent(PAST_MESSAGE);
  });
});
