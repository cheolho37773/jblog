import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * M4-U8d ① 선작성: 공용 검색 칸 AdminSearchField (지시서 규약 1·2·3).
 * - form[role=search] 안의 input[type=search]. 접근 가능한 이름과 placeholder는 label.
 * - 입력을 멈춘 뒤 300ms, Enter는 바로 onSearch(앞뒤 공백을 뺀 값). Enter 뒤 같은 검색이 한 번 더 나가지 않는다.
 * - value(주소의 검색어)가 바뀌면 글자를 맞추되, 내가 치고 있는 글자는 늦게 바뀐 주소가 덮지 않는다.
 * - 화면을 떠나면(unmount) 예약된 검색은 나가지 않는다.
 * 가짜 타이머는 저장소의 기존 방식(shouldAdvanceTime + userEvent advanceTimers)을 따른다.
 */

const DEBOUNCE_MS = 300;

interface Props {
  label: string;
  value: string;
  onSearch: (q: string) => void;
  className?: string;
}

async function loadField(): Promise<ComponentType<Props>> {
  const path = './AdminSearchField';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    AdminSearchField?: ComponentType<Props>;
  };
  if (!loaded.AdminSearchField) throw new Error('AdminSearchField export가 없다');
  return loaded.AdminSearchField;
}

async function renderField(props: Partial<Props> = {}) {
  const Field = await loadField();
  const onSearch = props.onSearch ?? vi.fn();
  const all: Props = { label: '파일 이름 검색', value: '', ...props, onSearch };
  const view = render(<Field {...all} />);
  const rerenderWith = (next: Partial<Props>) => view.rerender(<Field {...all} {...next} />);
  return { onSearch: onSearch as ReturnType<typeof vi.fn>, view, rerenderWith };
}

function startTimers() {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const box = () => screen.getByRole('searchbox');

afterEach(() => {
  vi.useRealTimers();
});

describe('AdminSearchField 구조 (규약 1)', () => {
  it('form[role=search] 안에 input[type=search]가 있고 이름과 placeholder가 label이다', async () => {
    await renderField({ label: '파일 이름 검색' });

    const form = screen.getByRole('search');
    expect(form.tagName).toBe('FORM');
    const input = screen.getByRole('searchbox', { name: '파일 이름 검색' });
    expect(form).toContainElement(input);
    expect(input).toHaveAttribute('type', 'search');
    expect(input).toHaveAttribute('placeholder', '파일 이름 검색');
  });

  it('label을 "제목 검색"으로 주면 글 목록과 같은 이름이다', async () => {
    await renderField({ label: '제목 검색' });

    expect(screen.getByRole('searchbox', { name: '제목 검색' })).toHaveAttribute(
      'placeholder',
      '제목 검색',
    );
  });

  it('처음 글자는 value다', async () => {
    await renderField({ value: '캐시' });

    expect(box()).toHaveValue('캐시');
  });

  it('className은 form에 붙는다', async () => {
    await renderField({ className: 'laptop:w-72' });

    expect(screen.getByRole('search')).toHaveClass('laptop:w-72');
  });
});

describe('찾는 때 (규약 2)', () => {
  it('입력을 멈춘 뒤 300ms에 onSearch를 한 번 부른다(그 전에는 부르지 않는다)', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField();

    await actor.type(box(), '캐시');
    await advance(DEBOUNCE_MS - 50);
    expect(onSearch).not.toHaveBeenCalled();

    await advance(100);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('캐시');
  });

  it('계속 치면 마지막 입력 뒤 300ms로 다시 센다(중간 글자로는 검색하지 않는다)', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField();

    await actor.type(box(), 'ab');
    await advance(DEBOUNCE_MS - 100);
    await actor.type(box(), 'cd');
    await advance(DEBOUNCE_MS - 100);
    expect(onSearch).not.toHaveBeenCalled();

    await advance(200);
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('abcd');
  });

  it('Enter는 기다리지 않고 바로 부르고, 300ms가 지나도 같은 검색이 한 번 더 나가지 않는다', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField();

    await actor.type(box(), '캐시{Enter}');
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('캐시');

    await advance(DEBOUNCE_MS * 2);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('앞뒤 공백은 빼고 부른다(300ms·Enter 모두)', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField();

    await actor.type(box(), '  a b  ');
    await advance(DEBOUNCE_MS + 50);
    expect(onSearch).toHaveBeenLastCalledWith('a b');

    // 칸 글자는 검색 뒤에도 그대로라 '  a b   c '가 된다. 안쪽 공백은 지키고 앞뒤만 뺀다.
    await actor.type(box(), ' c {Enter}');
    expect(onSearch).toHaveBeenLastCalledWith('a b   c');
  });

  it('공백만 치고 Enter를 누르면 빈 검색어("")로 부른다', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField();

    await actor.type(box(), '   {Enter}');

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith('');
  });

  it('글자를 모두 지우면 300ms 뒤 빈 검색어("")로 부른다', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField({ value: '캐시' });

    await actor.clear(box());
    await advance(DEBOUNCE_MS + 50);

    expect(onSearch).toHaveBeenCalledWith('');
  });

  it('Enter 뒤 이어서 더 치면 그 글자는 다시 300ms 뒤에 부른다', async () => {
    const actor = startTimers();
    const { onSearch } = await renderField();

    await actor.type(box(), 'a{Enter}');
    await actor.type(box(), 'b');
    await advance(DEBOUNCE_MS + 50);

    expect(onSearch.mock.calls.map(([q]) => q)).toEqual(['a', 'ab']);
  });

  it('화면을 떠나면(unmount) 예약된 검색은 나가지 않는다', async () => {
    const actor = startTimers();
    const { onSearch, view } = await renderField();

    await actor.type(box(), '캐시');
    view.unmount();
    await advance(DEBOUNCE_MS * 2);

    expect(onSearch).not.toHaveBeenCalled();
  });
});

describe('주소(value)와 입력 글자 (규약 3)', () => {
  it('내가 친 글자가 아닌 value로 바뀌면(뒤로 가기) 칸의 글자를 맞춘다', async () => {
    const { rerenderWith } = await renderField({ value: 'cache' });

    rerenderWith({ value: 'react' });

    expect(box()).toHaveValue('react');
  });

  it('value가 빈 값으로 바뀌면(올린 뒤 검색어 지움) 칸이 비워진다', async () => {
    const { rerenderWith } = await renderField({ value: 'cache' });

    rerenderWith({ value: '' });

    expect(box()).toHaveValue('');
  });

  it('내가 보낸 검색어가 주소에 반영돼 value가 같아져도 글자는 그대로다', async () => {
    const actor = startTimers();
    const { rerenderWith } = await renderField();

    await actor.type(box(), '캐시{Enter}');
    rerenderWith({ value: '캐시' });

    expect(box()).toHaveValue('캐시');
  });

  it('치는 중에 늦게 바뀐 주소(앞서 보낸 검색어)가 지금 치는 글자를 덮지 않는다', async () => {
    const actor = startTimers();
    const { onSearch, rerenderWith } = await renderField();

    await actor.type(box(), 'ab');
    await advance(DEBOUNCE_MS + 50);
    expect(onSearch).toHaveBeenLastCalledWith('ab');
    await actor.type(box(), 'c');

    rerenderWith({ value: 'ab' });

    expect(box()).toHaveValue('abc');
    await advance(DEBOUNCE_MS + 50);
    expect(onSearch).toHaveBeenLastCalledWith('abc');
  });

  it('공백을 낀 검색어는 trim한 값이 주소에 와도 글자를 덮지 않는다', async () => {
    const actor = startTimers();
    const { rerenderWith } = await renderField();

    await actor.type(box(), 'ab {Enter}');
    rerenderWith({ value: 'ab' });

    expect(box()).toHaveValue('ab ');
  });

  it('글자를 치고 300ms 안에 value가 바깥에서 바뀌면 예약된 검색은 나가지 않고 칸이 새 value를 보인다', async () => {
    const actor = startTimers();
    const { onSearch, rerenderWith } = await renderField({ value: 'old' });

    await actor.type(box(), 'x');
    await advance(DEBOUNCE_MS - 100);
    rerenderWith({ value: '' });

    expect(box()).toHaveValue('');
    await advance(DEBOUNCE_MS * 2);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('예약된 뒤 onSearch가 바뀌면 나갈 때 최신 onSearch를 부른다', async () => {
    const actor = startTimers();
    const { onSearch, rerenderWith } = await renderField();
    const latest = vi.fn();

    await actor.type(box(), 'a');
    rerenderWith({ onSearch: latest });
    await advance(DEBOUNCE_MS + 50);

    expect(latest).toHaveBeenCalledExactlyOnceWith('a');
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("'a'·'ab'를 잇달아 보낸 뒤 value가 'a' → 'ab'로 차례로 바뀌어도 그 사이 친 글자를 덮지 않는다", async () => {
    const actor = startTimers();
    const { onSearch, rerenderWith } = await renderField();

    await actor.type(box(), 'a');
    await advance(DEBOUNCE_MS + 50);
    await actor.type(box(), 'b');
    await advance(DEBOUNCE_MS + 50);
    expect(onSearch.mock.calls.map((call) => call[0])).toEqual(['a', 'ab']);
    await actor.type(box(), 'c');

    rerenderWith({ value: 'a' });
    expect(box()).toHaveValue('abc');
    rerenderWith({ value: 'ab' });
    expect(box()).toHaveValue('abc');

    await advance(DEBOUNCE_MS + 50);
    expect(onSearch).toHaveBeenLastCalledWith('abc');
  });
});
