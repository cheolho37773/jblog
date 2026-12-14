import { describe, expect, it } from 'vitest';

/**
 * M3-12c ① 선작성: 미디어 화면 표시 변환 (지시서 규약 5·10).
 * - formatBytes: 1024 미만 "<n> B", 1024×1024 미만 "<x.x> KB", 그 이상 "<x.x> MB"(소수 첫째 자리 반올림).
 * - usageLabel: post→"글 #<id>"(링크 /admin/posts/<id>), post_draft→"글 작업본", project→"프로젝트", experience→"경력", profile→"프로필"(링크 없음).
 */

type Usage = {
  ownerType: 'post' | 'post_draft' | 'project' | 'experience' | 'profile';
  ownerId: string;
};
interface FormatModule {
  formatBytes(bytes: number): string;
  usageLabel(usage: Usage): { text: string; href?: string };
}

async function load(): Promise<FormatModule> {
  const path = './media-format';
  return (await import(/* @vite-ignore */ path)) as FormatModule;
}

const KB = 1024;
const MB = 1024 * 1024;

describe('formatBytes (규약 5)', () => {
  it.each([
    [0, '0 B'],
    [1, '1 B'],
    [1023, '1023 B'],
    [KB, '1.0 KB'],
    [1536, '1.5 KB'],
    [2048, '2.0 KB'],
    [1500, '1.5 KB'],
    [MB - KB, '1023.0 KB'],
    [MB - 1, '1.0 MB'],
    [MB - 52, '1023.9 KB'],
    [MB, '1.0 MB'],
    [1100000, '1.0 MB'],
    [1320000, '1.3 MB'],
    [2.5 * MB, '2.5 MB'],
    [10 * MB, '10.0 MB'],
  ])('%i 바이트는 %j', async (bytes, expected) => {
    const { formatBytes } = await load();

    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe('usageLabel (규약 10)', () => {
  it('post는 "글 #<id>"이고 /admin/posts/<id>로 링크한다', async () => {
    const { usageLabel } = await load();

    expect(usageLabel({ ownerType: 'post', ownerId: '12' })).toEqual({
      text: '글 #12',
      href: '/admin/posts/12',
    });
  });

  it.each([
    ['post_draft', '글 작업본'],
    ['project', '프로젝트'],
    ['experience', '경력'],
    ['profile', '프로필'],
  ] as const)('%s는 "%s"이고 링크가 없다', async (ownerType, text) => {
    const { usageLabel } = await load();

    const label = usageLabel({ ownerType, ownerId: '99' });

    expect(label.text).toBe(text);
    expect(label.href).toBeUndefined();
  });
});
