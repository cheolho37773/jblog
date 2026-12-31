import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * M4-08a ① 선작성: 공용 안내 Notices (지시서 동작 규약 18, "테스트 대상 인터페이스" components/admin/Notices.tsx).
 * admin-site-settings에서 옮긴 것이라 DOM은 그대로다: 항상 있는 aria-live="polite" 문단(status 안내가 들어간다)과 alert 문단.
 */

type Notice = { kind: 'status' | 'alert'; text: string };

async function loadNotices(): Promise<ComponentType<{ notice: Notice | null }>> {
  const path = './Notices';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    Notices?: ComponentType<{ notice: Notice | null }>;
  };
  if (!loaded.Notices) throw new Error('Notices가 없다');
  return loaded.Notices;
}

describe('Notices', () => {
  it('안내가 없어도 aria-live="polite" 영역은 있고 비어 있다(변화를 알리려면 먼저 있어야 한다)', async () => {
    const Notices = await loadNotices();

    const { container } = render(<Notices notice={null} />);

    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('status 안내는 aria-live="polite" 영역 안에 보이고 alert는 만들지 않는다', async () => {
    const Notices = await loadNotices();

    const { container } = render(<Notices notice={{ kind: 'status', text: '저장했습니다.' }} />);

    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent('저장했습니다.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('alert 안내는 role="alert"로 알리고 polite 영역에는 넣지 않는다', async () => {
    const Notices = await loadNotices();

    const { container } = render(<Notices notice={{ kind: 'alert', text: '실패했습니다.' }} />);

    expect(screen.getByRole('alert')).toHaveTextContent('실패했습니다.');
    expect(container.querySelector('[aria-live="polite"]')).toBeEmptyDOMElement();
  });

  it('안내를 null로 바꾸면 사라진다', async () => {
    const Notices = await loadNotices();
    const { rerender, container } = render(
      <Notices notice={{ kind: 'alert', text: '실패했습니다.' }} />,
    );

    rerender(<Notices notice={null} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(container).not.toHaveTextContent('실패했습니다.');
  });
});
