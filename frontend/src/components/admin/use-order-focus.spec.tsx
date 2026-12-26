import { act, render, screen } from '@testing-library/react';
import type { ComponentType, RefObject } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * M4-08a ① 선작성: 순서 바꾼 뒤 포커스 복원 useOrderFocus (지시서 동작 규약 7·18, "테스트 대상 인터페이스" use-order-focus.ts).
 * - remember({id, direction})로 옮긴 행·방향을 적어 두고, 요청이 끝나(pending false) 목록이 있으면 그 행의 같은 방향 버튼에 포커스를 둔다.
 * - 옮긴 뒤 그 방향 버튼이 끝에 닿아 disabled면 반대 방향 버튼에 둔다. forget()하면 옮기지 않는다.
 * - 요청 중(pending true)에는 꺼진 버튼이라 포커스를 줄 수 없으므로 기다린다. 한 번 옮기면 다시 옮기지 않는다.
 * 훅은 containerRef가 가리키는 요소 안에서 OrderButtons(공용)를 찾는다고 보고, 하네스가 OrderButtons를 그린다.
 */

type Direction = 'up' | 'down';
type Api = {
  containerRef: RefObject<HTMLDivElement | null>;
  remember(moved: { id: number; direction: Direction }): void;
  forget(): void;
};
type HarnessProps = { ids: number[] | undefined; pending: boolean; onApi: (api: Api) => void };

async function makeHarness(): Promise<ComponentType<HarnessProps>> {
  const hookPath = './use-order-focus';
  const buttonsPath = './OrderButtons';
  const hook = (await import(/* @vite-ignore */ hookPath)) as {
    useOrderFocus: (options: { ids: number[] | undefined; pending: boolean }) => Api;
  };
  const buttons = (await import(/* @vite-ignore */ buttonsPath)) as {
    OrderButtons: ComponentType<{
      id: number;
      name: string;
      index: number;
      lastIndex: number;
      locked: boolean;
      onMove: (direction: Direction) => void;
    }>;
  };
  return function Harness({ ids, pending, onApi }: HarnessProps) {
    const api = hook.useOrderFocus({ ids, pending });
    onApi(api);
    return (
      <div ref={api.containerRef}>
        {(ids ?? []).map((id, index) => (
          <buttons.OrderButtons
            key={id}
            id={id}
            name={`항목${id}`}
            index={index}
            lastIndex={(ids ?? []).length - 1}
            locked={pending}
            onMove={() => {}}
          />
        ))}
      </div>
    );
  };
}

const button = (id: number, direction: Direction) =>
  screen.getByRole('button', { name: `항목${id} ${direction === 'up' ? '위로' : '아래로'} 이동` });

async function setup(initialIds: number[]) {
  const Harness = await makeHarness();
  let api!: Api;
  const onApi = (next: Api) => {
    api = next;
  };
  const view = render(<Harness ids={initialIds} pending={false} onApi={onApi} />);
  const update = (ids: number[] | undefined, pending: boolean) =>
    act(() => view.rerender(<Harness ids={ids} pending={pending} onApi={onApi} />));
  return { api: () => api, update };
}

describe('useOrderFocus', () => {
  it('위로 옮긴 뒤 목록이 바뀌고 요청이 끝나면 그 행의 위로 이동 버튼에 포커스를 둔다', async () => {
    const { api, update } = await setup([1, 2, 3, 4]);

    act(() => api().remember({ id: 3, direction: 'up' }));
    await update([1, 2, 3, 4], true);
    await update([1, 3, 2, 4], false);

    expect(button(3, 'up')).toHaveFocus();
  });

  it('아래로 옮긴 뒤에는 그 행의 아래로 이동 버튼에 포커스를 둔다', async () => {
    const { api, update } = await setup([1, 2, 3, 4]);

    act(() => api().remember({ id: 2, direction: 'down' }));
    await update([1, 2, 3, 4], true);
    await update([1, 3, 2, 4], false);

    expect(button(2, 'down')).toHaveFocus();
  });

  it('맨 위로 올라가 위로 버튼이 disabled가 되면 반대(아래로) 버튼에 둔다', async () => {
    const { api, update } = await setup([1, 2, 3]);

    act(() => api().remember({ id: 2, direction: 'up' }));
    await update([1, 2, 3], true);
    await update([2, 1, 3], false);

    expect(button(2, 'up')).toBeDisabled();
    expect(button(2, 'down')).toHaveFocus();
  });

  it('맨 아래로 내려가 아래로 버튼이 disabled가 되면 위로 버튼에 둔다', async () => {
    const { api, update } = await setup([1, 2, 3]);

    act(() => api().remember({ id: 2, direction: 'down' }));
    await update([1, 2, 3], true);
    await update([1, 3, 2], false);

    expect(button(2, 'down')).toBeDisabled();
    expect(button(2, 'up')).toHaveFocus();
  });

  it('요청 중(pending)에는 포커스를 옮기지 않는다', async () => {
    const { api, update } = await setup([1, 2, 3, 4]);

    act(() => api().remember({ id: 3, direction: 'up' }));
    await update([1, 3, 2, 4], true);

    expect(button(3, 'up')).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it('forget()하면 요청이 끝나도 포커스를 옮기지 않는다', async () => {
    const { api, update } = await setup([1, 2, 3, 4]);

    act(() => api().remember({ id: 3, direction: 'up' }));
    act(() => api().forget());
    await update([1, 3, 2, 4], true);
    await update([1, 3, 2, 4], false);

    expect(document.body).toHaveFocus();
  });

  it('기억한 것이 없으면 목록이 바뀌어도 포커스를 옮기지 않는다', async () => {
    const { update } = await setup([1, 2, 3]);

    await update([2, 1, 3], false);

    expect(document.body).toHaveFocus();
  });

  it('한 번 옮긴 뒤에는 목록이 다시 바뀌어도 포커스를 다시 가져가지 않는다', async () => {
    const { api, update } = await setup([1, 2, 3, 4]);
    act(() => api().remember({ id: 3, direction: 'up' }));
    await update([1, 3, 2, 4], false);
    expect(button(3, 'up')).toHaveFocus();

    act(() => button(1, 'down').focus());
    await update([1, 2, 3, 4], false);

    expect(button(1, 'down')).toHaveFocus();
  });

  it('목록이 아직 없으면(ids undefined) 기다리고 목록이 오면 옮긴다', async () => {
    const { api, update } = await setup([1, 2, 3]);

    act(() => api().remember({ id: 2, direction: 'down' }));
    await update(undefined, false);
    expect(document.body).toHaveFocus();
    await update([1, 2, 3, 4], false);

    expect(button(2, 'down')).toHaveFocus();
  });
});
