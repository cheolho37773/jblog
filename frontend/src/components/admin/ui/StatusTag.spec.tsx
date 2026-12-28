import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusTag } from './StatusTag';

// 기준: M4-U1 지시서 "StatusTagProps"·"모양 규칙" 표.

const TONES = ['success', 'warning', 'neutral', 'draft', 'info', 'danger'] as const;

function renderTag(props: Partial<Parameters<typeof StatusTag>[0]> = {}) {
  const { container } = render(
    <StatusTag tone="success" {...props}>
      발행됨
    </StatusTag>,
  );
  return container.firstElementChild as HTMLElement;
}

describe('StatusTag', () => {
  it.each(TONES)('%s는 status-%s-bg 배경과 status-%s-text 글자 토큰을 쓴다', (tone) => {
    const className = renderTag({ tone }).className;

    expect(className).toMatch(new RegExp(`\\bbg-status-${tone}-bg\\b`));
    expect(className).toMatch(new RegExp(`\\btext-status-${tone}-text\\b`));
  });

  it('rounded-md와 text-admin-group을 쓴다', () => {
    const className = renderTag().className;

    expect(className).toMatch(/\brounded-md\b/);
    expect(className).toMatch(/\btext-admin-group\b/);
  });

  it('children 글자가 보인다', () => {
    expect(renderTag().textContent).toContain('발행됨');
  });

  it('점은 기본으로 있고 장식(aria-hidden)이다', () => {
    const tag = renderTag();
    const dot = tag.querySelector('[aria-hidden="true"]');

    expect(dot).not.toBeNull();
    expect(dot?.textContent).toBe('');
  });

  it('dot={false}이면 점이 없다', () => {
    expect(renderTag({ dot: false }).querySelector('[aria-hidden="true"]')).toBeNull();
  });
});
