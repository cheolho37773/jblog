import { afterEach, describe, expect, it } from 'vitest';
import { trapTabFocus } from './useModalDialog';

/**
 * M3-12a ③ 독립 검증: useModalDialog의 Tab 가둠(trapTabFocus) 회귀.
 * 처음·끝 판정에서 tabindex=-1을 빼도(M3-12a) 기존 사용처(모바일 메뉴·검색)처럼 버튼·링크만 있는 창은 그대로 돈다.
 */

function dialogWith(html: string): HTMLDialogElement {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = html;
  dialog.setAttribute('open', '');
  dialog.addEventListener('keydown', trapTabFocus);
  document.body.append(dialog);
  return dialog;
}

function pressTab(dialog: HTMLDialogElement, shiftKey = false): boolean {
  const event = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  (document.activeElement ?? dialog).dispatchEvent(event);
  return event.defaultPrevented;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('trapTabFocus', () => {
  it('마지막 요소에서 Tab은 처음으로, 처음에서 Shift+Tab은 마지막으로 돈다', () => {
    const dialog = dialogWith(
      '<a href="/x" id="a">링크</a><button id="b">버튼</button><input id="c" />',
    );
    const [a, , c] = ['a', 'b', 'c'].map((id) => dialog.querySelector<HTMLElement>(`#${id}`)!);

    c!.focus();
    expect(pressTab(dialog)).toBe(true);
    expect(document.activeElement).toBe(a);

    expect(pressTab(dialog, true)).toBe(true);
    expect(document.activeElement).toBe(c);
  });

  it('중간 요소의 Tab은 가로채지 않는다', () => {
    const dialog = dialogWith(
      '<button id="a">가</button><button id="b">나</button><button id="c">다</button>',
    );
    dialog.querySelector<HTMLElement>('#b')!.focus();

    expect(pressTab(dialog)).toBe(false);
  });

  it('tabindex=-1 요소와 비활성 버튼은 처음·끝으로 치지 않는다', () => {
    const dialog = dialogWith(
      '<button id="first">처음</button><button id="last">끝</button><input id="hidden" tabindex="-1" /><button disabled>끔</button>',
    );
    const first = dialog.querySelector<HTMLElement>('#first')!;

    dialog.querySelector<HTMLElement>('#last')!.focus();
    expect(pressTab(dialog)).toBe(true);
    expect(document.activeElement).toBe(first);
  });

  it('Tab이 아닌 키는 건드리지 않는다', () => {
    const dialog = dialogWith('<button id="a">가</button>');
    dialog.querySelector<HTMLElement>('#a')!.focus();
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });

    document.activeElement!.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });
});
