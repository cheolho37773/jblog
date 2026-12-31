import { describe, expect, it } from 'vitest';

/**
 * M4-06b ① 선작성: 프로젝트 절대 주소 (사이트맵이 쓴다, 지시서 규약 12).
 * 계약: features/projects/lib/project-url.ts  projectAbsoluteUrl(slug, siteUrl) -> `new URL('/projects/{slug}', siteUrl)` 절대 주소
 */

type ProjectAbsoluteUrl = (slug: string, siteUrl: string) => string;

async function load(): Promise<ProjectAbsoluteUrl> {
  const path = './project-url';
  const mod = (await import(/* @vite-ignore */ path)) as { projectAbsoluteUrl: ProjectAbsoluteUrl };
  return mod.projectAbsoluteUrl;
}

describe('projectAbsoluteUrl', () => {
  it.each(['https://example.com', 'https://example.com/'])(
    '사이트 주소 %s에서 https://example.com/projects/x를 돌려준다',
    async (siteUrl) => {
      const url = await load();
      expect(url('x', siteUrl)).toBe('https://example.com/projects/x');
    },
  );

  it('프로토콜 뒤에 연속 슬래시(//)가 없다', async () => {
    const url = await load();
    expect(url('x', 'https://example.com/').replace('https://', '')).not.toContain('//');
  });

  it('포트가 있는 사이트 주소도 유지한다', async () => {
    const url = await load();
    expect(url('my-project', 'http://localhost:3200/')).toBe(
      'http://localhost:3200/projects/my-project',
    );
  });
});
