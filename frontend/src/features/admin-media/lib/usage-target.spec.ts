import { describe, expect, it } from 'vitest';

/**
 * M4-U8f ① 선작성: 사용처 하나를 화면에 쓸 값으로 바꾸는 usageTargetOf (지시서 규약 1·2).
 * 입력 { ownerType, ownerId, title, postId } → { kind(종류 표시, 없으면 null), name, href(없으면 null) }.
 * - post: 글 / title / /admin/posts/{postId}      - post_draft: 수정본 / title / /admin/posts/{postId} (ownerId가 아니라 postId)
 * - project: 프로젝트 / title / /admin/projects/{ownerId}     - experience: 경력 / title / /admin/experiences
 * - profile: kind null / "프로필" / /admin/profile
 * - 프로필이 아닌데 title이 null이면 없어진 대상: 종류는 그대로, name "삭제된 항목", href null.
 */

interface Usage {
  ownerType: 'post' | 'post_draft' | 'project' | 'experience' | 'profile';
  ownerId: string;
  title: string | null;
  postId: number | null;
}
interface Target {
  kind: string | null;
  name: string;
  href: string | null;
}
interface UsageTargetModule {
  usageTargetOf(usage: Usage): Target;
}

async function load(): Promise<UsageTargetModule> {
  const path = './usage-target';
  return (await import(/* @vite-ignore */ path)) as UsageTargetModule;
}

describe('usageTargetOf: 다섯 종류의 종류 표시·이름·이동 주소 (규약 1)', () => {
  it.each([
    [
      { ownerType: 'post', ownerId: '41', title: '캐시 이야기', postId: 12 },
      { kind: '글', name: '캐시 이야기', href: '/admin/posts/12' },
    ],
    [
      { ownerType: 'post_draft', ownerId: '77', title: '캐시 이야기 고치는 중', postId: 12 },
      { kind: '수정본', name: '캐시 이야기 고치는 중', href: '/admin/posts/12' },
    ],
    [
      { ownerType: 'project', ownerId: '5', title: 'jblog', postId: null },
      { kind: '프로젝트', name: 'jblog', href: '/admin/projects/5' },
    ],
    [
      { ownerType: 'experience', ownerId: '8', title: '가나다 주식회사', postId: null },
      { kind: '경력', name: '가나다 주식회사', href: '/admin/experiences' },
    ],
    [
      { ownerType: 'profile', ownerId: '1', title: null, postId: null },
      { kind: null, name: '프로필', href: '/admin/profile' },
    ],
  ] as Array<[Usage, Target]>)('%j', async (usage, expected) => {
    const { usageTargetOf } = await load();

    expect(usageTargetOf(usage)).toEqual(expected);
  });

  it('글과 수정본은 ownerId가 아니라 postId로 이동한다', async () => {
    const { usageTargetOf } = await load();

    expect(
      usageTargetOf({ ownerType: 'post_draft', ownerId: '999', title: 't', postId: 3 }).href,
    ).toBe('/admin/posts/3');
    expect(usageTargetOf({ ownerType: 'post', ownerId: '999', title: 't', postId: 4 }).href).toBe(
      '/admin/posts/4',
    );
  });

  it('프로젝트는 postId가 아니라 ownerId로 이동한다', async () => {
    const { usageTargetOf } = await load();

    expect(usageTargetOf({ ownerType: 'project', ownerId: '6', title: 'p', postId: 99 }).href).toBe(
      '/admin/projects/6',
    );
  });

  it('프로젝트 ownerId는 주소에 넣기 전에 인코딩한다', async () => {
    const { usageTargetOf } = await load();

    expect(
      usageTargetOf({ ownerType: 'project', ownerId: '../a?b', title: 'p', postId: null }).href,
    ).toBe('/admin/projects/..%2Fa%3Fb');
  });

  it('프로필은 title이 와도 이름은 "프로필"이고 종류 표시가 없다', async () => {
    const { usageTargetOf } = await load();

    expect(
      usageTargetOf({ ownerType: 'profile', ownerId: '1', title: '다른 이름', postId: null }),
    ).toEqual({ kind: null, name: '프로필', href: '/admin/profile' });
  });
});

describe('usageTargetOf: 없어진 대상 (규약 2)', () => {
  it.each([
    ['post', '글'],
    ['post_draft', '수정본'],
    ['project', '프로젝트'],
    ['experience', '경력'],
  ] as const)(
    '%s의 title이 null이면 종류 "%s"와 "삭제된 항목"이고 이동하지 않는다',
    async (ownerType, kind) => {
      const { usageTargetOf } = await load();

      expect(usageTargetOf({ ownerType, ownerId: '5', title: null, postId: null })).toEqual({
        kind,
        name: '삭제된 항목',
        href: null,
      });
    },
  );
});
