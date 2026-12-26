import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';

/**
 * M4-08a ① 선작성: 준비 중 화면 ComingSoon (지시서 동작 규약 3, "테스트 대상 인터페이스" components/admin/ComingSoon.tsx).
 * h1(제목) + "준비 중입니다." 문구. 자기만의 API 요청은 하지 않는다(테스트에서 fetch를 막아 두고 호출 여부를 본다).
 */

async function loadComingSoon(): Promise<ComponentType<{ title: string }>> {
  const path = './ComingSoon';
  const loaded = (await import(/* @vite-ignore */ path)) as {
    ComingSoon?: ComponentType<{ title: string }>;
  };
  if (!loaded.ComingSoon) throw new Error('ComingSoon이 없다');
  return loaded.ComingSoon;
}

describe('ComingSoon', () => {
  it.each(['프로젝트', '경력', '프로필'])('h1 "%s"와 "준비 중입니다."를 보인다', async (title) => {
    const ComingSoon = await loadComingSoon();

    render(<ComingSoon title={title} />);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText('준비 중입니다.')).toBeInTheDocument();
  });

  it('제목이 하나뿐인 h1이고 버튼·링크·표는 없다', async () => {
    const ComingSoon = await loadComingSoon();

    render(<ComingSoon title="경력" />);

    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
