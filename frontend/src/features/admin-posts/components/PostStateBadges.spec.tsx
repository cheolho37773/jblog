import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PostStateBadges, STATE_LABELS } from './PostStateBadges';

// 기준: M4-U4 지시서 규약 5 — 상태는 StatusTag(발행 success, 초안 neutral, 예약 warning), 작업본이 있으면 "편집 중" draft를 더한다.
// 색은 StatusTag의 톤 이름(bg-status-<톤>-bg)까지만 본다. 실제 색·한 줄·옆으로 놓임은 e2e/admin-post-list-layout.spec.ts가 계산값으로 본다.

const TONE_OF_STATE = {
  PUBLISHED: 'success',
  DRAFT: 'neutral',
  SCHEDULED: 'warning',
} as const;

const toneClass = (tone: string) => new RegExp(`\\bbg-status-${tone}-bg\\b`);

describe('STATE_LABELS', () => {
  it('초안·발행·예약 글자', () => {
    expect(STATE_LABELS).toEqual({ DRAFT: '초안', PUBLISHED: '발행', SCHEDULED: '예약' });
  });
});

describe('PostStateBadges', () => {
  it.each(Object.entries(TONE_OF_STATE))('%s는 %s 톤 표시이다', (state, tone) => {
    render(<PostStateBadges state={state as keyof typeof TONE_OF_STATE} hasDraft={false} />);

    const tag = screen.getByText(STATE_LABELS[state as keyof typeof TONE_OF_STATE]);
    expect(tag.className).toMatch(toneClass(tone));
  });

  it('표시 앞에 장식 점(aria-hidden)이 있고 글자가 함께 있다', () => {
    render(<PostStateBadges state="PUBLISHED" hasDraft={false} />);

    const tag = screen.getByText('발행');
    expect(tag.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('작업본이 없으면 "편집 중"이 없다', () => {
    render(<PostStateBadges state="PUBLISHED" hasDraft={false} />);

    expect(screen.queryByText('편집 중')).toBeNull();
  });

  it('작업본이 있으면 상태 표시 뒤에 draft 톤의 "편집 중"을 더한다', () => {
    render(<PostStateBadges state="PUBLISHED" hasDraft />);

    const state = screen.getByText('발행');
    const editing = screen.getByText('편집 중');
    expect(editing.className).toMatch(toneClass('draft'));
    expect(state.compareDocumentPosition(editing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(state.parentElement).toBe(editing.parentElement);
  });
});
