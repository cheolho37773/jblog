import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { EMPTY_FIELDS, type EditorFields } from '../lib/editor-fields';

/**
 * M3-12b1 ① 선작성: 충돌 확인창 ConflictDialog 단독 (지시서 동작 규약 3·4·6·10).
 * - 모달 <dialog>, 이름 = 종류별 제목, 설명 = 종류별 문구(정확히). 버튼 [서버 버전 불러오기]·[내 버전 적용]·[나중에].
 * - "변경 비교" region: 본문 줄 비교(<pre>, 줄마다 `+ `·`- `·`  ` 표시, 같은 줄 접기) + 본문 밖 필드 목록("이름: 서버 값 → 내 값", 없으면 "내용이 같습니다.").
 * - [내 버전 적용]은 확인 단계("내 버전으로 덮어쓸까요?")를 거치고 확인했을 때만 onApplyMine. 취소하면 충돌 확인창으로 돌아간다.
 * - allowApplyMine=false(작업본 폐기 중 충돌)면 [내 버전 적용]이 없다. Esc = [나중에].
 */

type Code = 'VERSION_CONFLICT' | 'DRAFT_REPLACED' | 'DRAFT_EXISTS' | 'POST_CHANGED';
interface Props {
  code: Code;
  server: EditorFields;
  mine: EditorFields;
  allowApplyMine: boolean;
  onLoadServer(): void;
  onApplyMine(): void;
  onLater(): void;
}

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './ConflictDialog';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    ConflictDialog?: ComponentType<Props>;
  };
  if (!loaded.ConflictDialog) throw new Error('ConflictDialog가 없다');
  return loaded.ConflictDialog;
}

const COPY: Record<Code, { title: string; description: string }> = {
  VERSION_CONFLICT: {
    title: '다른 곳에서 먼저 저장했습니다',
    description: '이 글이 다른 탭이나 기기에서 저장되었습니다. 어느 내용을 쓸지 고르세요.',
  },
  DRAFT_REPLACED: {
    title: '작업본이 새로 만들어졌습니다',
    description:
      '다른 곳에서 작업본이 폐기되고 새로 만들어졌습니다. 내 편집 내용은 이 브라우저에 보관했습니다.',
  },
  DRAFT_EXISTS: {
    title: '이미 작업본이 있습니다',
    description: '다른 곳에서 이 글의 작업본을 먼저 만들었습니다.',
  },
  POST_CHANGED: {
    title: '공개본이 바뀌었습니다',
    description:
      '편집을 시작한 뒤 공개된 글이 바뀌었습니다. 최신 공개본에 내 변경을 다시 적용할지 고르세요.',
  },
};
const CONFIRM_TITLE = '내 버전으로 덮어쓸까요?';
const CONFIRM_DESCRIPTION = '서버의 변경 내용이 내 버전으로 바뀝니다.';
const SAME_TEXT = '내용이 같습니다.';

const fields = (overrides: Partial<EditorFields> = {}): EditorFields => ({
  ...EMPTY_FIELDS,
  title: '글 제목',
  slug: 'a-post',
  contentMd: '본문 첫 줄',
  ...overrides,
});

interface Handlers {
  onLoadServer: Mock<() => void>;
  onApplyMine: Mock<() => void>;
  onLater: Mock<() => void>;
}

async function renderDialog(overrides: Partial<Props> = {}) {
  const Dialog = await loadDialog();
  const handlers: Handlers = { onLoadServer: vi.fn(), onApplyMine: vi.fn(), onLater: vi.fn() };
  const props: Props = {
    code: 'VERSION_CONFLICT',
    server: fields({ title: '서버 제목', contentMd: '같은 줄\n서버 줄' }),
    mine: fields({ title: '내 제목', contentMd: '같은 줄\n내 줄' }),
    allowApplyMine: true,
    ...handlers,
    ...overrides,
  };
  render(<Dialog {...props} />);
  return handlers;
}

const dialogNamed = (name: string) => screen.getByRole('dialog', { name });
const compareRegion = () => screen.getByRole('region', { name: '변경 비교' });
const normalized = (element: HTMLElement) => (element.textContent ?? '').replace(/\s+/g, ' ');

/** 브라우저가 Esc에 하는 일: cancel 이벤트 뒤 dialog를 닫는다(close 이벤트). */
function pressEscape(dialog: HTMLElement) {
  act(() => {
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    (dialog as HTMLDialogElement).close();
  });
}

beforeEach(() => {
  polyfillDialog();
});

describe('종류별 제목·설명 (규약 3)', () => {
  it.each(Object.entries(COPY) as Array<[Code, { title: string; description: string }]>)(
    '%s: 모달 dialog의 이름이 종류별 제목이고 설명 문구가 정확히 보인다',
    async (code, copy) => {
      await renderDialog({ code });

      const dialog = dialogNamed(copy.title);
      expect(dialog).toHaveAttribute('open');
      expect(within(dialog).getByText(copy.description)).toBeInTheDocument();
    },
  );

  it('버튼은 [서버 버전 불러오기]·[내 버전 적용]·[나중에]이고 서버 버전 불러오기가 첫 버튼이다', async () => {
    await renderDialog();

    const dialog = dialogNamed(COPY.VERSION_CONFLICT.title);
    const names = within(dialog)
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(names).toEqual(['서버 버전 불러오기', '내 버전 적용', '나중에']);
  });

  it('allowApplyMine=false(작업본 폐기 중 충돌)면 [내 버전 적용]이 없다', async () => {
    await renderDialog({ code: 'DRAFT_REPLACED', allowApplyMine: false });

    const dialog = dialogNamed(COPY.DRAFT_REPLACED.title);
    expect(within(dialog).queryByRole('button', { name: '내 버전 적용' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: '서버 버전 불러오기' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '나중에' })).toBeInTheDocument();
  });
});

describe('변경 비교 (규약 4, 10)', () => {
  it('"변경 비교" region 안에 본문 줄 비교(<pre>)와 필드 목록이 있다', async () => {
    await renderDialog();

    const region = compareRegion();
    expect(dialogNamed(COPY.VERSION_CONFLICT.title)).toContainElement(region);
    expect(region.querySelector('pre')).not.toBeNull();
  });

  it('본문: 서버에만 있는 줄은 "- ", 내 버전에만 있는 줄은 "+ ", 같은 줄은 "  "로 표시 글자가 붙는다', async () => {
    await renderDialog();

    const pre = compareRegion().querySelector('pre')!;
    const text = pre.textContent ?? '';
    expect(text).toContain('- 서버 줄');
    expect(text).toContain('+ 내 줄');
    expect(text).toContain('  같은 줄');
    expect(text).not.toContain('- 같은 줄');
    expect(text).not.toContain('+ 같은 줄');
  });

  it('같은 줄이 길게 이어지면 앞뒤 3줄만 두고 "… 같은 줄 N개"로 접는다', async () => {
    const common = Array.from({ length: 20 }, (_, index) => `공통 ${index + 1}`);
    await renderDialog({
      server: fields({ contentMd: [...common, '서버 끝'].join('\n') }),
      mine: fields({ contentMd: [...common, '내 끝'].join('\n') }),
    });

    const text = compareRegion().querySelector('pre')!.textContent ?? '';
    expect(text).toContain('… 같은 줄 17개');
    expect(text).toContain('공통 18');
    expect(text).toContain('공통 20');
    expect(text).not.toContain('공통 5');
    expect(text).toContain('- 서버 끝');
    expect(text).toContain('+ 내 끝');
  });

  it('본문 밖 필드: 값이 다른 필드만 "이름: 서버 값 → 내 값"으로 나열한다', async () => {
    await renderDialog({
      server: fields({ title: '서버 제목', tags: ['A'], isFeatured: false }),
      mine: fields({ title: '내 제목', tags: ['A', 'B'], isFeatured: true }),
    });

    const text = normalized(compareRegion());
    expect(text).toMatch(/제목:?\s*서버 제목\s*→\s*내 제목/);
    expect(text).toMatch(/태그:?\s*A\s*→\s*A, B/);
    expect(text).toMatch(/Featured:?\s*아니오\s*→\s*예/);
    expect(text).not.toMatch(/주소:?\s*a-post\s*→/);
    expect(text).not.toContain(SAME_TEXT);
  });

  it('본문 밖 필드가 모두 같으면 "내용이 같습니다."를 보인다', async () => {
    await renderDialog({
      server: fields({ contentMd: '서버 본문' }),
      mine: fields({ contentMd: '내 본문' }),
    });

    expect(within(compareRegion()).getByText(SAME_TEXT)).toBeInTheDocument();
  });

  it('비교 영역은 세로로 넘치면 영역 안에서 스크롤한다(overflow-y auto/scroll)', async () => {
    await renderDialog();

    const scrollable = [compareRegion(), ...compareRegion().querySelectorAll<HTMLElement>('*')]
      .map((element) => element.className)
      .some((className) =>
        /overflow-y-(auto|scroll)|overflow-(auto|scroll)/.test(String(className)),
      );
    expect(scrollable).toBe(true);
  });
});

describe('선택 (규약 5·6·7)', () => {
  it('[서버 버전 불러오기] → onLoadServer 한 번', async () => {
    const handlers = await renderDialog();

    await userEvent.click(screen.getByRole('button', { name: '서버 버전 불러오기' }));

    expect(handlers.onLoadServer).toHaveBeenCalledTimes(1);
    expect(handlers.onApplyMine).not.toHaveBeenCalled();
    expect(handlers.onLater).not.toHaveBeenCalled();
  });

  it('[나중에] → onLater 한 번', async () => {
    const handlers = await renderDialog();

    await userEvent.click(screen.getByRole('button', { name: '나중에' }));

    expect(handlers.onLater).toHaveBeenCalledTimes(1);
    expect(handlers.onLoadServer).not.toHaveBeenCalled();
  });

  it('Esc는 [나중에]와 같다(onLater)', async () => {
    const handlers = await renderDialog();

    pressEscape(dialogNamed(COPY.VERSION_CONFLICT.title));

    expect(handlers.onLater).toHaveBeenCalled();
    expect(handlers.onApplyMine).not.toHaveBeenCalled();
    expect(handlers.onLoadServer).not.toHaveBeenCalled();
  });

  it('[내 버전 적용] → 확인 단계가 열리고 아직 onApplyMine은 부르지 않는다', async () => {
    const handlers = await renderDialog();

    await userEvent.click(screen.getByRole('button', { name: '내 버전 적용' }));

    const confirm = dialogNamed(CONFIRM_TITLE);
    expect(within(confirm).getByText(CONFIRM_DESCRIPTION)).toBeInTheDocument();
    expect(handlers.onApplyMine).not.toHaveBeenCalled();
  });

  it('확인 단계에서 [확인] → onApplyMine 한 번', async () => {
    const handlers = await renderDialog();
    await userEvent.click(screen.getByRole('button', { name: '내 버전 적용' }));

    await userEvent.click(within(dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '확인' }));

    expect(handlers.onApplyMine).toHaveBeenCalledTimes(1);
    expect(handlers.onLoadServer).not.toHaveBeenCalled();
  });

  it('확인 단계에서 [취소] → onApplyMine 없이 충돌 확인창으로 돌아간다', async () => {
    const handlers = await renderDialog();
    await userEvent.click(screen.getByRole('button', { name: '내 버전 적용' }));

    await userEvent.click(within(dialogNamed(CONFIRM_TITLE)).getByRole('button', { name: '취소' }));

    expect(handlers.onApplyMine).not.toHaveBeenCalled();
    expect(handlers.onLater).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: CONFIRM_TITLE })).toBeNull();
    expect(dialogNamed(COPY.VERSION_CONFLICT.title)).toHaveAttribute('open');
    expect(screen.getByRole('button', { name: '내 버전 적용' })).toBeInTheDocument();
  });

  it('확인 단계에서 Esc → onApplyMine 없이 충돌 확인창으로 돌아간다(충돌 확인창이 닫히지 않는다)', async () => {
    const handlers = await renderDialog();
    await userEvent.click(screen.getByRole('button', { name: '내 버전 적용' }));

    pressEscape(dialogNamed(CONFIRM_TITLE));

    expect(handlers.onApplyMine).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: CONFIRM_TITLE })).toBeNull();
    expect(dialogNamed(COPY.VERSION_CONFLICT.title)).toBeInTheDocument();
  });
});
