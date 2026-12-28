import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { ConfirmDialog } from '../ConfirmDialog';
import { ActionMenu } from './ActionMenu';

// 기준: M4-U1 지시서 "ActionMenu 동작" 1~8. 위치 계산·portal 여부는 고정하지 않는다.
// 7의 "표 안에서도 잘리지 않음·화면 끝에서 위쪽·왼쪽으로 열림"은 실제 배치가 필요해 E2E(admin-ui.spec.ts)에서 본다.

const MENU_LABEL = '첫 글 작업 더 보기';
const OPEN_SETTLE_MS = 50; // 여는 동작이 스스로 닫힘을 일으키지 않는지 볼 때 기다리는 시간

type ItemMocks = {
  onPreview: () => void;
  onRun: () => void;
  onDisabled: () => void;
  onDelete: () => void;
};

function buildMocks(): ItemMocks {
  return { onPreview: vi.fn(), onRun: vi.fn(), onDisabled: vi.fn(), onDelete: vi.fn() };
}

// 항목 4개: 실행, 비활성(가운데), 링크, 위험. 마지막이 위험이라 ArrowUp·End 검증이 쉽다.
function items(mocks: ItemMocks) {
  return [
    { label: '실행', onSelect: mocks.onRun },
    { label: '비활성 작업', onSelect: mocks.onDisabled, disabled: true },
    { label: '미리보기', href: '/posts/first' },
    { label: '삭제', onSelect: mocks.onDelete, tone: 'danger' as const },
  ];
}

function renderMenu(mocks = buildMocks(), props: { busy?: boolean } = {}) {
  render(
    <>
      <button type="button">앞 버튼</button>
      <ActionMenu label={MENU_LABEL} items={items(mocks)} {...props} />
      <button type="button">뒤 버튼</button>
      <input aria-label="바깥 입력" />
    </>,
  );
  return { mocks, trigger: screen.getByRole('button', { name: MENU_LABEL }) };
}

const menuItems = () => screen.getAllByRole('menuitem');
const queryMenu = () => screen.queryByRole('menu');

describe('ActionMenu 열기·구조 (동작 1)', () => {
  it('닫혀 있으면 aria-haspopup="menu"·aria-expanded=false이고 메뉴가 DOM에 없다', () => {
    const { trigger } = renderMenu();

    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('title', MENU_LABEL);
    expect(queryMenu()).toBeNull();
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
  });

  it('열면 aria-expanded=true이고 label이 이름인 role=menu 안에 menuitem이 항목 수만큼 있다', async () => {
    const { trigger } = renderMenu();

    await userEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: MENU_LABEL })).toBeInTheDocument();
    expect(menuItems().map((item) => item.textContent)).toEqual([
      '실행',
      '비활성 작업',
      '미리보기',
      '삭제',
    ]);
  });

  it('href 항목은 링크 주소를 가지고, newTab이면 새 탭으로 열리며 opener를 끊는다', async () => {
    render(
      <ActionMenu
        label={MENU_LABEL}
        items={[
          { label: '같은 탭', href: '/a' },
          { label: '새 탭', href: '/b', newTab: true },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: MENU_LABEL }));

    const same = screen.getByRole('menuitem', { name: '같은 탭' });
    const other = screen.getByRole('menuitem', { name: '새 탭' });
    expect(same).toHaveAttribute('href', '/a');
    expect(same).not.toHaveAttribute('target', '_blank');
    expect(other).toHaveAttribute('href', '/b');
    expect(other).toHaveAttribute('target', '_blank');
    expect(other.getAttribute('rel')).toMatch(/noopener/);
  });

  it('여는 동작 자체가 메뉴를 닫지 않는다', async () => {
    const { trigger } = renderMenu();

    await userEvent.click(trigger);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, OPEN_SETTLE_MS));
    });

    expect(queryMenu()).not.toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('⋯ 버튼을 다시 누르면 닫힌다', async () => {
    const { trigger } = renderMenu();

    await userEvent.click(trigger);
    await userEvent.click(trigger);

    expect(queryMenu()).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('ActionMenu 열 때 포커스 (동작 2)', () => {
  it('클릭으로 열면 첫 항목에 포커스가 간다', async () => {
    const { trigger } = renderMenu();

    await userEvent.click(trigger);

    await waitFor(() => expect(menuItems()[0]).toHaveFocus());
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
    ['아래 화살표', '{ArrowDown}'],
  ])('%s로 열면 첫 항목에 포커스가 간다', async (_name, keys) => {
    const { trigger } = renderMenu();
    trigger.focus();

    await userEvent.keyboard(keys);

    await waitFor(() => expect(menuItems()[0]).toHaveFocus());
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('위 화살표로 열면 마지막 항목에 포커스가 간다', async () => {
    const { trigger } = renderMenu();
    trigger.focus();

    await userEvent.keyboard('{ArrowUp}');

    await waitFor(() => expect(menuItems().at(-1)).toHaveFocus());
  });
});

describe('ActionMenu 화살표 이동 (동작 3)', () => {
  it('아래 화살표는 다음 항목으로 가고 끝에서 처음으로 돈다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.keyboard('{ArrowDown}');
    expect(menuItems()[1]).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(menuItems()[3]).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(menuItems()[0]).toHaveFocus();
  });

  it('위 화살표는 이전 항목으로 가고 처음에서 마지막으로 돈다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.keyboard('{ArrowUp}');
    expect(menuItems()[3]).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(menuItems()[2]).toHaveFocus();
  });

  it('Home은 처음, End는 마지막 항목으로 간다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.keyboard('{End}');
    expect(menuItems()[3]).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(menuItems()[0]).toHaveFocus();
  });

  it('비활성 항목에도 화살표로 포커스가 간다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.keyboard('{ArrowDown}');

    expect(screen.getByRole('menuitem', { name: '비활성 작업' })).toHaveFocus();
  });
});

describe('ActionMenu 닫기 (동작 4)', () => {
  it('Esc는 메뉴를 닫고 ⋯ 버튼으로 포커스를 돌린다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.keyboard('{Escape}');

    expect(queryMenu()).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('Tab은 메뉴를 닫고 ⋯ 버튼 기준 다음 요소로 포커스가 간다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.tab();

    expect(queryMenu()).toBeNull();
    expect(screen.getByRole('button', { name: '뒤 버튼' })).toHaveFocus();
  });

  it('Shift+Tab은 메뉴를 닫고 ⋯ 버튼 기준 이전 요소로 포커스가 간다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.tab({ shift: true });

    expect(queryMenu()).toBeNull();
    expect(screen.getByRole('button', { name: '앞 버튼' })).toHaveFocus();
  });

  it('바깥을 누르면 닫히고 누른 곳의 포커스를 뺏지 않는다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    await userEvent.click(screen.getByRole('textbox', { name: '바깥 입력' }));

    expect(queryMenu()).toBeNull();
    expect(screen.getByRole('textbox', { name: '바깥 입력' })).toHaveFocus();
  });
});

describe('ActionMenu 항목 선택 (동작 5)', () => {
  it('클릭으로 고르면 닫히고, onSelect가 불릴 때 포커스가 이미 ⋯ 버튼에 있다', async () => {
    const mocks = buildMocks();
    let focusedAtCall: Element | null = null;
    mocks.onRun = vi.fn(() => {
      focusedAtCall = document.activeElement;
    });
    const { trigger } = renderMenu(mocks);
    await userEvent.click(trigger);

    await userEvent.click(screen.getByRole('menuitem', { name: '실행' }));

    expect(mocks.onRun).toHaveBeenCalledTimes(1);
    expect(focusedAtCall).toBe(trigger);
    expect(queryMenu()).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('%s로 고르면 onSelect가 한 번 불리고 그때 포커스는 ⋯ 버튼이다', async (_name, keys) => {
    const mocks = buildMocks();
    let focusedAtCall: Element | null = null;
    mocks.onDelete = vi.fn(() => {
      focusedAtCall = document.activeElement;
    });
    const { trigger } = renderMenu(mocks);
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());
    await userEvent.keyboard('{End}');

    await userEvent.keyboard(keys);

    expect(mocks.onDelete).toHaveBeenCalledTimes(1);
    expect(focusedAtCall).toBe(trigger);
    expect(queryMenu()).toBeNull();
  });

  it('onSelect가 ConfirmDialog를 열고 취소하면 포커스가 ⋯ 버튼으로 돌아온다', async () => {
    polyfillDialog();
    function Harness() {
      const [confirming, setConfirming] = useState(false);
      return (
        <>
          <ActionMenu
            label={MENU_LABEL}
            items={[{ label: '삭제', tone: 'danger', onSelect: () => setConfirming(true) }]}
          />
          {confirming ? (
            <ConfirmDialog
              title="삭제할까요?"
              description="되돌릴 수 없습니다"
              onConfirm={() => setConfirming(false)}
              onCancel={() => setConfirming(false)}
            />
          ) : null}
        </>
      );
    }
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: MENU_LABEL });

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: '삭제' }));
    await userEvent.click(await screen.findByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();
  });
});

describe('ActionMenu 비활성 항목 (동작 6)', () => {
  it('href가 있는 비활성 항목은 href 속성이 없고 aria-disabled="true"이다 (가운데 클릭·새 탭 열기 차단)', async () => {
    render(
      <ActionMenu
        label={MENU_LABEL}
        items={[{ label: '미리보기', href: '/posts/first', newTab: true, disabled: true }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: MENU_LABEL }));

    const item = screen.getByRole('menuitem', { name: '미리보기' });
    expect(item).not.toHaveAttribute('href');
    expect(item).toHaveAttribute('aria-disabled', 'true');
  });

  it('비활성 항목은 aria-disabled이다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);

    expect(screen.getByRole('menuitem', { name: '비활성 작업' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: '실행' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('클릭해도 실행되지 않고 메뉴가 닫히지 않는다', async () => {
    const { trigger, mocks } = renderMenu();
    await userEvent.click(trigger);

    await userEvent.click(screen.getByRole('menuitem', { name: '비활성 작업' }));

    expect(mocks.onDisabled).not.toHaveBeenCalled();
    expect(queryMenu()).not.toBeNull();
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('포커스를 두고 %s를 눌러도 실행되지 않고 메뉴가 닫히지 않는다', async (_name, keys) => {
    const { trigger, mocks } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: '비활성 작업' })).toHaveFocus();

    await userEvent.keyboard(keys);

    expect(mocks.onDisabled).not.toHaveBeenCalled();
    expect(queryMenu()).not.toBeNull();
  });

  it('href가 있는 비활성 항목은 클릭의 기본 이동이 막히고 메뉴가 닫히지 않는다', async () => {
    render(
      <ActionMenu
        label={MENU_LABEL}
        items={[{ label: '미리보기', href: '/posts/first', disabled: true }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: MENU_LABEL }));
    const link = screen.getByRole('menuitem', { name: '미리보기' });

    const click = createEvent.click(link, { cancelable: true });
    fireEvent(link, click);

    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(click.defaultPrevented).toBe(true);
    expect(queryMenu()).not.toBeNull();
  });
});

describe('ActionMenu 스크롤·리사이즈 (동작 7 중 브라우저 배치가 필요 없는 부분)', () => {
  it('열린 채 창이 스크롤되면 닫고, 포커스가 메뉴 안에 있었으면 ⋯ 버튼으로 돌린다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    fireEvent.scroll(window);

    await waitFor(() => expect(queryMenu()).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it('스크롤로 닫힐 때 ⋯ 버튼 포커스 복귀가 화면을 다시 스크롤하지 않는다 (preventScroll)', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());
    const focusSpy = vi.spyOn(trigger, 'focus');

    fireEvent.scroll(window);

    await waitFor(() => expect(queryMenu()).toBeNull());
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('가로 스크롤 표 같은 조상 요소가 스크롤돼도 닫힌다', async () => {
    render(
      <div data-testid="table-scroller" style={{ overflowX: 'auto' }}>
        <ActionMenu label={MENU_LABEL} items={[{ label: '실행', onSelect: vi.fn() }]} />
      </div>,
    );
    const trigger = screen.getByRole('button', { name: MENU_LABEL });
    await userEvent.click(trigger);
    expect(queryMenu()).not.toBeNull();

    fireEvent.scroll(screen.getByTestId('table-scroller'));

    await waitFor(() => expect(queryMenu()).toBeNull());
  });

  it('창 크기가 바뀌면 닫고 포커스를 ⋯ 버튼으로 돌린다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);
    await waitFor(() => expect(menuItems()[0]).toHaveFocus());

    fireEvent(window, new Event('resize'));

    await waitFor(() => expect(queryMenu()).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it('닫혀 있을 때 스크롤·리사이즈는 아무 일도 하지 않는다', () => {
    const { trigger } = renderMenu();

    fireEvent.scroll(window);
    fireEvent(window, new Event('resize'));

    expect(queryMenu()).toBeNull();
    expect(trigger).not.toHaveFocus();
  });
});

describe('ActionMenu 항목 모양 (동작 8)', () => {
  // text-danger는 포커스 배경(admin-active) 위에서 Light 4.48:1로 미달이라 status-danger-text를 쓴다.
  it('위험 항목만 text-status-danger-text를 쓰고 text-danger는 쓰지 않는다', async () => {
    const { trigger } = renderMenu();
    await userEvent.click(trigger);

    const danger = screen.getByRole('menuitem', { name: '삭제' }).className;
    expect(danger).toMatch(/\btext-status-danger-text\b/);
    expect(danger).not.toMatch(/(?<![\w-])text-danger\b/);
    expect(screen.getByRole('menuitem', { name: '실행' }).className).not.toMatch(
      /\btext-status-danger-text\b/,
    );
  });
});

describe('ActionMenu busy (요청 중)', () => {
  it('busy이면 ⋯ 버튼이 aria-disabled이고 disabled 속성은 없다(포커스 유지)', () => {
    const { trigger } = renderMenu(buildMocks(), { busy: true });

    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    expect(trigger).not.toHaveAttribute('disabled');
  });

  it('busy이면 클릭해도 열리지 않고 포커스는 버튼에 남는다', async () => {
    const { trigger } = renderMenu(buildMocks(), { busy: true });

    await userEvent.click(trigger);

    expect(queryMenu()).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it.each(['{Enter}', ' ', '{ArrowDown}', '{ArrowUp}'])(
    'busy이면 키 %j로도 열리지 않는다',
    async (keys) => {
      const { trigger } = renderMenu(buildMocks(), { busy: true });
      trigger.focus();

      await userEvent.keyboard(keys);

      expect(queryMenu()).toBeNull();
      expect(trigger).toHaveFocus();
    },
  );

  it('busy가 아니면 aria-disabled가 아니다', () => {
    const { trigger } = renderMenu();

    expect(trigger).not.toHaveAttribute('aria-disabled', 'true');
  });
});

beforeEach(() => {
  polyfillDialog();
});
