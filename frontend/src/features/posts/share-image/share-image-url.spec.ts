import { describe, expect, it } from 'vitest';
import { postShareImagePath } from './share-image-url';

const post = { slug: 'dummy-post', title: '제목', category: { name: 'Backend', slug: 'backend' } };

describe('postShareImagePath', () => {
  it('글 주소 아래의 png이고 버전이 붙는다', () => {
    expect(postShareImagePath(post)).toMatch(
      /^\/blog\/dummy-post\/share-image\.png\?v=[0-9a-f]{10}$/,
    );
  });

  it('같은 내용이면 같은 주소다', () => {
    expect(postShareImagePath({ ...post })).toBe(postShareImagePath(post));
  });

  it('제목·카테고리가 바뀌면 주소가 바뀐다(메신저가 주소로 캐시한다)', () => {
    const paths = [
      post,
      { ...post, title: '새 제목' },
      { ...post, category: { name: 'Frontend', slug: 'backend' } },
      { ...post, category: null },
    ].map(postShareImagePath);

    expect(new Set(paths).size).toBe(paths.length);
  });
});
