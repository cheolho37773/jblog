import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../../../test/admin/browser-mocks';
import { pressEscape } from '../../../../test/admin/editor-env';

/**
 * M3-12b2 ① 선작성: 주소 변경 확인창 SlugChangeDialog 단독 (지시서 동작 규약 5·10).
 * - dialog "주소 변경", 설명 "이전 주소는 새 주소로 이동합니다. 사용한 주소는 다시 쓸 수 없습니다."
 * - textbox "새 주소": 지금 slug로 채워 열린다. 영문 소문자·숫자·`-`만. 아니면 [변경] 비활성 + "영문 소문자, 숫자, -만 쓸 수 있습니다.".
 *   지금 주소와 같아도 [변경] 비활성.
 * - [변경] → onSubmit(slug). pending이면 비활성(중복 요청 없음).
 * - error {kind:'reserved', suggestions}: 확인창 안 role="alert" "이미 쓰였거나 예약된 주소입니다." + 제안 버튼(누르면 입력에 채움, 자동 제출 없음).
 *   error {kind:'invalid'}: 확인창 안 형식 안내.
 * - [취소]·Esc → onCancel. 열릴 때 입력에 포커스, 닫히면 연 버튼으로.
 */

type SlugError = { kind: 'reserved'; suggestions: string[] } | { kind: 'invalid' } | null;
interface Props {
  currentSlug: string;
  pending: boolean;
  error: SlugError;
  onSubmit(slug: string): void;
  onCancel(): void;
}

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './SlugChangeDialog';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    SlugChangeDialog?: ComponentType<Props>;
  };
  if (!loaded.SlugChangeDialog) throw new Error('SlugChangeDialog가 없다');
  return loaded.SlugChangeDialog;
}

const TITLE = '주소 변경';
const DESCRIPTION = '이전 주소는 새 주소로 이동합니다. 사용한 주소는 다시 쓸 수 없습니다.';
const FORMAT_HINT = '영문 소문자, 숫자, -만 쓸 수 있습니다.';
const RESERVED_ALERT = '이미 쓰였거나 예약된 주소입니다.';

async function renderDialog(overrides: Partial<Props> = {}) {
  const Dialog = await loadDialog();
  const handlers = { onSubmit: vi.fn(), onCancel: vi.fn() };
  const props: Props = {
    currentSlug: 'current-post',
    pending: false,
    error: null,
    ...handlers,
    ...overrides,
  };
  const view = render(<Dialog {...props} />);
  return {
    ...handlers,
    rerender: (next: Partial<Props>) => view.rerender(<Dialog {...props} {...next} />),
  };
}

const dialog = () => screen.getByRole('dialog', { name: TITLE });
const input = () => within(dialog()).getByRole('textbox', { name: '새 주소' });
const submit = () => within(dialog()).getByRole('button', { name: '변경' });

function typeSlug(value: string) {
  fireEvent.change(input(), { target: { value } });
}

beforeEach(() => {
  polyfillDialog();
});

describe('열림·입력 (규약 5)', () => {
  it('설명 문구가 보이고 새 주소 입력이 지금 slug로 채워지며 포커스가 있다', async () => {
    await renderDialog();

    expect(within(dialog()).getByText(DESCRIPTION)).toBeInTheDocument();
    expect(input()).toHaveValue('current-post');
    expect(input()).toHaveFocus();
  });

  it('지금 주소와 같으면 [변경]이 비활성이다(요청 없음)', async () => {
    const handlers = await renderDialog();

    expect(submit()).toBeDisabled();
    await userEvent.click(submit());

    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ['대문자', 'New-Post'],
    ['공백', 'new post'],
    ['밑줄', 'new_post'],
    ['한글', '새-주소'],
    ['빈 값', ''],
  ])('형식이 아니면(%s) [변경]이 비활성이고 형식 안내가 보인다', async (_name, value) => {
    const handlers = await renderDialog();

    typeSlug(value);

    expect(submit()).toBeDisabled();
    expect(within(dialog()).getByText(FORMAT_HINT)).toBeInTheDocument();
    await userEvent.click(submit());
    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });

  it('형식에 맞고 지금과 다르면 [변경]이 켜지고 형식 안내가 없다', async () => {
    await renderDialog();

    typeSlug('new-post-2');

    expect(submit()).toBeEnabled();
    expect(within(dialog()).queryByText(FORMAT_HINT)).toBeNull();
  });

  it('[변경] → onSubmit(입력한 주소) 한 번', async () => {
    const handlers = await renderDialog();

    typeSlug('new-post-2');
    await userEvent.click(submit());

    expect(handlers.onSubmit).toHaveBeenCalledTimes(1);
    expect(handlers.onSubmit).toHaveBeenCalledWith('new-post-2');
  });

  it('요청 중(pending)에는 [변경]이 비활성이라 다시 눌러도 나가지 않는다', async () => {
    const handlers = await renderDialog({ pending: true });

    typeSlug('new-post-2');
    expect(submit()).toBeDisabled();
    await userEvent.click(submit());

    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });
});

describe('거부 안내 (규약 5)', () => {
  it('reserved면 확인창 안에 role="alert"로 안내하고 제안 버튼을 보인다(요청 없음)', async () => {
    const handlers = await renderDialog({
      error: { kind: 'reserved', suggestions: ['taken-2', 'taken-3', 'taken-4'] },
    });

    expect(within(dialog()).getByRole('alert')).toHaveTextContent(RESERVED_ALERT);
    for (const slug of ['taken-2', 'taken-3', 'taken-4']) {
      expect(within(dialog()).getByRole('button', { name: slug })).toBeInTheDocument();
    }
    expect(handlers.onSubmit).not.toHaveBeenCalled();
  });

  it('제안 버튼을 누르면 입력에 채우기만 하고 자동으로 제출하지 않는다', async () => {
    const handlers = await renderDialog({
      error: { kind: 'reserved', suggestions: ['taken-2', 'taken-3'] },
    });
    typeSlug('taken');

    await userEvent.click(within(dialog()).getByRole('button', { name: 'taken-3' }));

    expect(input()).toHaveValue('taken-3');
    expect(handlers.onSubmit).not.toHaveBeenCalled();
    expect(submit()).toBeEnabled();
    await userEvent.click(submit());
    expect(handlers.onSubmit).toHaveBeenCalledWith('taken-3');
  });

  it('제안이 없는 reserved도 안내는 보이고 제안 버튼은 없다', async () => {
    await renderDialog({ error: { kind: 'reserved', suggestions: [] } });

    expect(within(dialog()).getByRole('alert')).toHaveTextContent(RESERVED_ALERT);
    const names = within(dialog())
      .getAllByRole('button')
      .map((button) => button.textContent?.trim())
      .sort();
    expect(names).toEqual(['변경', '취소']);
  });

  it('invalid면 확인창 안에 형식 안내를 role="alert"로 보인다', async () => {
    await renderDialog({ error: { kind: 'invalid' } });

    expect(within(dialog()).getByRole('alert')).toHaveTextContent(FORMAT_HINT);
  });

  it('오류가 없으면 alert가 없다', async () => {
    await renderDialog();

    expect(within(dialog()).queryByRole('alert')).toBeNull();
  });
});

describe('닫기·포커스 복귀 (규약 10)', () => {
  it('[취소] → onCancel 한 번, 제출하지 않는다', async () => {
    const handlers = await renderDialog();

    typeSlug('new-post-2');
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
              currentSlug="current-post"
              pending={false}
              error={null}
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
