import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathnameOf } from '../../../test/admin/render-admin';

/**
 * M4-10b ① 선작성: 화면 안 링크를 누를 때 떠나기 확인 useLeaveGuard (지시서 동작 규약 26, 테스트 대상 인터페이스).
 * - active인 동안 같은 창에서 다른 화면으로 가는 링크 클릭을 가로채 pendingHref에 담는다(이동은 막는다).
 * - confirm()이면 그 주소로 이동하고, cancel()이면 남는다. 새 탭으로 여는 클릭·같은 화면 앵커는 건드리지 않는다.
 * - 정한 것: 이동은 next/navigation의 router.push다. window.location으로 옮기면 이탈 경고(beforeunload)가 한 번 더 뜬다.
 * pendingHref의 모양(경로인지 절대 주소인지)은 정하지 않는다. 경로로 바꿔 비교한다.
 */

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/projects/new',
}));

/** next/link가 그린 결과(<a>)만 있으면 되므로 라우터 없이 a로 그린다. */
const TARGET = '/admin/posts';

interface LeaveGuard {
  pendingHref: string | null;
  confirm(): void;
  cancel(): void;
}

/** 링크가 스스로 처리한 클릭(next/link의 onClick에 해당). 가로챈 클릭은 여기까지 오지 않아야 한다. */
const linkClicked = vi.fn();

async function setup(active: boolean) {
  const path = './use-leave-guard';
  const { useLeaveGuard } = (await import(/* @vite-ignore */ path)) as {
    useLeaveGuard: (active: boolean) => LeaveGuard;
  };
  let current!: LeaveGuard;
  function Host({ on }: { on: boolean }) {
    const guard = useLeaveGuard(on);
    // 렌더 결과를 테스트가 읽는다(훅의 최신 반환값).
    current = guard;
    return (
      <div>
        <output>{guard.pendingHref ?? '없음'}</output>
        <a href={TARGET} onClick={linkClicked}>
          글<span>안쪽 글자</span>
        </a>
        <a href="/admin/posts" target="_blank" rel="noreferrer" onClick={linkClicked}>
          새 탭 링크
        </a>
        <a href="#main" onClick={linkClicked}>
          본문으로
        </a>
        <a href="/uploads/a.pdf" download onClick={linkClicked}>
          내려받기
        </a>
        <a href="https://example.com/a" onClick={linkClicked}>
          외부 링크
        </a>
        <a href="?page=2#main" onClick={linkClicked}>
          다른 쪽 앵커
        </a>
        <a href={TARGET} target="_self" onClick={linkClicked}>
          같은 창 링크
        </a>
        <button type="button" onClick={linkClicked}>
          버튼
        </button>
      </div>
    );
  }
  const view = render(<Host on={active} />);
  return { guard: () => current, setActive: (on: boolean) => view.rerender(<Host on={on} />) };
}

const link = (name: string) => screen.getByRole('link', { name });
// jsdom이 이동을 시도하며 경고를 찍지 않게, 훅이 다 본 뒤(window 버블 단계) 기본 동작을 막고 그 전에 막혔는지만 기록한다.
let defaultPrevented: boolean | undefined;
const swallow = (event: Event) => {
  defaultPrevented = event.defaultPrevented;
  event.preventDefault();
};

beforeEach(() => {
  nav.push.mockClear();
  linkClicked.mockClear();
  defaultPrevented = undefined;
  window.addEventListener('click', swallow);
});
afterEach(() => window.removeEventListener('click', swallow));

/** 가로채면 false(기본 동작이 막힘). */
const click = (element: HTMLElement, init: MouseEventInit = {}) =>
  fireEvent.click(element, { button: 0, ...init });

describe('가로채기', () => {
  it('active면 링크 클릭을 막고 pendingHref에 주소를 담으며, 링크의 자체 처리와 이동은 일어나지 않는다', async () => {
    const { guard } = await setup(true);
    expect(guard().pendingHref).toBeNull();

    expect(click(link('글안쪽 글자'))).toBe(false);

    expect(pathnameOf(guard().pendingHref!)).toBe('/admin/posts');
    expect(linkClicked).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('링크 안의 요소를 눌러도 가로챈다', async () => {
    const { guard } = await setup(true);

    click(screen.getByText('안쪽 글자'));

    expect(pathnameOf(guard().pendingHref!)).toBe('/admin/posts');
  });

  it('active가 아니면 건드리지 않는다. 켰다 꺼도 그렇다', async () => {
    const { guard, setActive } = await setup(false);
    click(link('글안쪽 글자'));
    expect(linkClicked).toHaveBeenCalledTimes(1);

    setActive(true);
    setActive(false);
    click(link('글안쪽 글자'));

    expect(linkClicked).toHaveBeenCalledTimes(2);
    expect(guard().pendingHref).toBeNull();
    expect(defaultPrevented).toBe(false);
  });
});

describe('떠나는 링크로 보는 경우', () => {
  it('쿼리가 다른 주소는 앵커가 있어도 가로채고 주소를 그대로 담는다', async () => {
    const { guard } = await setup(true);

    expect(click(link('다른 쪽 앵커'))).toBe(false);

    expect(guard().pendingHref).toMatch(/\?page=2#main$/);
  });

  it('target="_self"는 같은 창이므로 가로챈다', async () => {
    const { guard } = await setup(true);

    expect(click(link('같은 창 링크'))).toBe(false);

    expect(pathnameOf(guard().pendingHref!)).toBe('/admin/posts');
  });
});

describe('건드리지 않는 클릭', () => {
  it.each([
    ['Cmd', { metaKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Shift', { shiftKey: true }],
    ['Alt', { altKey: true }],
    ['가운데 버튼을', { button: 1 }],
  ])('%s 누른 클릭(새 탭·새 창·내려받기)은 그대로 둔다', async (_name, init) => {
    const { guard } = await setup(true);

    click(link('글안쪽 글자'), init);

    expect(defaultPrevented).toBe(false);
    expect(linkClicked).toHaveBeenCalledTimes(1);
    expect(guard().pendingHref).toBeNull();
  });

  it.each(['새 탭 링크', '본문으로', '내려받기', '외부 링크'])(
    '"%s"(target=_blank·같은 화면 앵커·내려받기·외부 주소)는 그대로 둔다',
    async (name) => {
      const { guard } = await setup(true);

      click(link(name));

      expect(defaultPrevented).toBe(false);
      expect(linkClicked).toHaveBeenCalledTimes(1);
      expect(guard().pendingHref).toBeNull();
    },
  );

  it('링크가 아닌 버튼은 그대로 둔다', async () => {
    const { guard } = await setup(true);

    click(screen.getByRole('button', { name: '버튼' }));

    expect(linkClicked).toHaveBeenCalledTimes(1);
    expect(guard().pendingHref).toBeNull();
  });
});

describe('확인·취소', () => {
  it('confirm()은 누른 링크의 주소로 한 번 이동한다', async () => {
    const { guard } = await setup(true);
    click(link('글안쪽 글자'));

    act(() => guard().confirm());

    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(pathnameOf(String(nav.push.mock.calls[0]![0]))).toBe('/admin/posts');
    expect(guard().pendingHref).toBeNull();
  });

  it('cancel()은 이동하지 않고 pendingHref를 비운다. 다시 누르면 다시 묻는다', async () => {
    const { guard } = await setup(true);
    click(link('글안쪽 글자'));

    act(() => guard().cancel());

    expect(guard().pendingHref).toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
    expect(click(link('글안쪽 글자'))).toBe(false);
    expect(pathnameOf(guard().pendingHref!)).toBe('/admin/posts');
  });
});
