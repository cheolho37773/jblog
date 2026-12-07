import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_FIELDS, type EditorMode } from '../lib/editor-fields';
import { PublishPanel } from './PublishPanel';

/**
 * M3-18 ① 선작성: 에디터 발행 패널의 카테고리 선택 (지시서 규약 16, 프론트 §7.3).
 * - 비활성 카테고리 옵션 글자는 "<name> (비활성)". 활성은 이름 그대로.
 * - 고른 카테고리가 비활성이면 select 아래에 안내를 보이고 select의 aria-describedby로 잇는다(초안·발행 글 모두).
 * - 그 밖 동작(없음 옵션, 고르면 onEdit({categoryId}))은 불변이다.
 */

const INACTIVE_HINT = '이 카테고리는 비활성이라 발행해도 공개 사이트에 보이지 않습니다.';

const category = (id: number, name: string, isActive = true) => ({
  id,
  name,
  slug: `slug-${id}`,
  sortOrder: id,
  isActive,
  postCount: 0,
  draftOnlyCount: 0,
});

const CATEGORIES = [category(1, '백엔드'), category(2, '일상', false), category(3, '프론트엔드')];

function renderPanel(
  categoryId: number | null,
  mode: EditorMode = 'draft',
  overrides: Partial<ComponentProps<typeof PublishPanel>> = {},
) {
  const onEdit = vi.fn();
  const panel = (id: number | null) => (
    <PublishPanel
      mode={mode}
      post={null}
      fields={{ ...EMPTY_FIELDS, categoryId: id }}
      categories={CATEGORIES}
      onEdit={onEdit}
      actions={null}
      locked={false}
      onPickCover={vi.fn()}
      {...overrides}
    />
  );
  const view = render(panel(categoryId));
  return { onEdit, rerenderWith: (id: number | null) => view.rerender(panel(id)) };
}

const select = () => screen.getByRole('combobox', { name: '카테고리' });

describe('카테고리 select의 옵션 글자 (규약 16)', () => {
  it.each(['new', 'draft', 'revision'] as const)(
    '%s: 비활성 카테고리는 "<name> (비활성)", 활성은 이름 그대로다',
    (mode) => {
      renderPanel(null, mode);

      const labels = [...select().querySelectorAll('option')].map((option) =>
        option.textContent?.trim(),
      );
      expect(labels).toEqual(['카테고리 없음', '백엔드', '일상 (비활성)', '프론트엔드']);
      expect(screen.getByRole('option', { name: '일상 (비활성)' })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: '일상' })).toBeNull();
    },
  );

  it('비활성 옵션도 고를 수 있다(disabled가 아니다)', () => {
    renderPanel(null);

    expect(screen.getByRole('option', { name: '일상 (비활성)' })).toBeEnabled();
  });

  it('값은 그대로 id다(옵션 value가 바뀌지 않는다)', () => {
    renderPanel(null);

    expect(screen.getByRole('option', { name: '일상 (비활성)' })).toHaveValue('2');
  });
});

describe('비활성 카테고리 안내 (규약 16)', () => {
  it.each(['new', 'draft', 'revision'] as const)(
    '%s: 고른 카테고리가 비활성이면 안내를 보이고 select의 aria-describedby로 잇는다',
    (mode) => {
      renderPanel(2, mode);

      const hint = screen.getByText(INACTIVE_HINT);
      expect(hint).toBeInTheDocument();
      expect(hint.id).not.toBe('');
      expect(select().getAttribute('aria-describedby')?.split(/\s+/)).toContain(hint.id);
    },
  );

  it('고른 카테고리가 활성이면 안내가 없고 aria-describedby도 이 안내를 가리키지 않는다', () => {
    renderPanel(1);

    expect(screen.queryByText(INACTIVE_HINT)).toBeNull();
    expect(select().getAttribute('aria-describedby') ?? '').toBe('');
  });

  it('카테고리 없음이면 안내가 없다', () => {
    renderPanel(null);

    expect(screen.queryByText(INACTIVE_HINT)).toBeNull();
  });

  it('목록에 없는 카테고리 id여도 오류 없이 안내 없이 그린다', () => {
    renderPanel(999);

    expect(screen.queryByText(INACTIVE_HINT)).toBeNull();
    expect(select()).toBeInTheDocument();
  });

  it('고른 값이 비활성에서 활성으로 바뀌면 안내가 사라진다', () => {
    const view = renderPanel(2);
    expect(screen.getByText(INACTIVE_HINT)).toBeInTheDocument();

    view.rerenderWith(1);

    expect(screen.queryByText(INACTIVE_HINT)).toBeNull();
  });
});

describe('그 밖의 카테고리 선택 동작은 그대로 (회귀)', () => {
  it('고른 값은 select의 값으로 보인다', () => {
    renderPanel(3);

    expect(select()).toHaveValue('3');
  });

  it('비활성 옵션을 고르면 onEdit({ categoryId })로 알린다', async () => {
    const { onEdit } = renderPanel(null);
    const { default: userEvent } = await import('@testing-library/user-event');

    await userEvent.selectOptions(select(), '2');

    expect(onEdit).toHaveBeenCalledWith({ categoryId: 2 });
  });

  it('"카테고리 없음"을 고르면 onEdit({ categoryId: null })로 알린다', async () => {
    const { onEdit } = renderPanel(1);
    const { default: userEvent } = await import('@testing-library/user-event');

    await userEvent.selectOptions(select(), '');

    expect(onEdit).toHaveBeenCalledWith({ categoryId: null });
  });

  it('locked면 select가 disabled다', () => {
    renderPanel(1, 'draft', { locked: true });

    expect(select()).toBeDisabled();
  });
});
