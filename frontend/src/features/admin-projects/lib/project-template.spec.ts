import { describe, expect, it } from 'vitest';

/**
 * M4-10b ① 선작성: 새 프로젝트 본문의 권장 구조 템플릿 (지시서 동작 규약 11, 프론트 §6.4).
 */

async function template(): Promise<string> {
  const path = './project-template';
  const loaded = (await import(/* @vite-ignore */ path)) as { PROJECT_CONTENT_TEMPLATE: string };
  return loaded.PROJECT_CONTENT_TEMPLATE;
}

describe('PROJECT_CONTENT_TEMPLATE (규약 11)', () => {
  it('제목 7개를 순서대로, 사이에 빈 줄 하나씩 두고 담는다', async () => {
    // 끝 줄바꿈은 규약이 정하지 않아 보지 않는다.
    expect((await template()).trimEnd()).toBe(
      [
        '## 개요',
        '## 해결한 문제',
        '## 기술 선택 이유',
        '## 내가 맡은 부분',
        '## 트러블슈팅',
        '## 성과',
        '## 회고',
      ].join('\n\n'),
    );
  });
});
