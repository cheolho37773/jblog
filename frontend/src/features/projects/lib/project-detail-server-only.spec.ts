// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M4-06b ① 선작성: 새 클라이언트 코드 없음 (지시서 규약 14, 규약 10 "원문은 클라이언트 컴포넌트에 넘기지 않는다").
 * 이 작업이 새로 만드는 파일에는 'use client'가 없고, 상세 조회 모듈은 server-only로 서버 밖에서 불러올 수 없다.
 * (정보 패널이 쓰는 기존 Button은 이미 클라이언트 컴포넌트다. 그것은 이 규칙의 대상이 아니다.)
 */

const SRC = path.resolve(__dirname, '../../..');
const NEW_FILES = [
  'lib/format-period.ts',
  'features/projects/lib/project-detail.ts',
  'features/projects/lib/project-detail-api.ts',
  'features/projects/lib/project-metadata.ts',
  'features/projects/lib/project-url.ts',
  'features/projects/components/ProjectInfoPanel.tsx',
  'app/(site)/projects/[slug]/page.tsx',
];
const USE_CLIENT = /^\s*['"]use client['"]/m;
const read = (file: string) => readFileSync(path.join(SRC, file), 'utf8');

describe('프로젝트 상세가 새로 만든 파일', () => {
  it.each(NEW_FILES)("%s 에는 'use client'가 없다", (file) => {
    expect(read(file)).not.toMatch(USE_CLIENT);
  });

  it('조회 모듈 project-detail-api.ts는 server-only를 불러온다(브라우저 번들에 들어갈 수 없다)', () => {
    expect(read('features/projects/lib/project-detail-api.ts')).toMatch(
      /^import ['"]server-only['"];?$/m,
    );
  });

  it('페이지는 원문(contentMd)을 정보 패널에 넘기지 않는다(패널은 contentMd를 받지 않는다)', () => {
    expect(read('features/projects/components/ProjectInfoPanel.tsx')).not.toContain('contentMd');
  });
});
