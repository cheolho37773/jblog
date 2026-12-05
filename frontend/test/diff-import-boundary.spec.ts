// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M3-12b1 ① 선작성: `diff`(jsdiff) 패키지가 공개 사이트 번들에 들어가지 않는다 (지시서 필수 검증 회귀, 프론트 §7.3).
 * 비교 보기는 관리자 에디터에서만 쓰므로 `diff`는 `src/features/admin-posts/` 안에서만 가져온다.
 * 정적 검사: 그 폴더 밖의 소스(공개 페이지·공용 컴포넌트·lib·app)에 `diff`를 가져오는 구문이 없어야 한다.
 * (빌드 산출물 검사는 기존 e2e/admin-public-bundle.spec.ts 방식이 맡는다.)
 */

const SRC = path.resolve(import.meta.dirname, '../src');
const ALLOWED = path.join(SRC, 'features', 'admin-posts') + path.sep;
const SOURCE_FILE = /\.(ts|tsx|mts|js|jsx|mjs)$/;

// from 'diff' · import 'diff' · import('diff') · require('diff') · 하위 경로(diff/lib/...)
const DIFF_IMPORT = /(?:from|import|require)\s*\(?\s*['"]diff(?:\/[^'"]*)?['"]/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return SOURCE_FILE.test(entry.name) ? [full] : [];
  });
}

describe('diff 패키지 import 경계', () => {
  it('검사 정규식이 import 형태를 모두 잡는다(거짓 통과 방지)', () => {
    for (const line of [
      "import { diffLines } from 'diff';",
      'import { diffLines } from "diff";',
      "import * as jsdiff from 'diff'",
      "const { diffLines } = require('diff');",
      "const jsdiff = await import('diff');",
      "import 'diff';",
      "import { diffLines } from 'diff/lib/diff/line';",
    ]) {
      expect(DIFF_IMPORT.test(line), line).toBe(true);
    }
    for (const line of [
      "import { diffBody } from './conflict-diff';",
      "import x from 'different';",
      "import x from '@/lib/diffusion';",
    ]) {
      expect(DIFF_IMPORT.test(line), line).toBe(false);
    }
  });

  it('src 소스 파일을 실제로 훑는다(빈 목록이면 검사가 의미 없다)', () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(100);
  });

  it('features/admin-posts/ 밖의 소스(공개 사이트·공용 코드)는 diff를 가져오지 않는다', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => !file.startsWith(ALLOWED))
      .filter((file) => DIFF_IMPORT.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file));

    expect(offenders).toEqual([]);
  });

  it('공개 사이트 쪽 폴더(app 공개 경로·components·lib)가 admin-posts의 비교 코드(conflict-diff)를 가져오지 않는다', () => {
    const publicRoots = ['components', 'lib', 'app'].map((name) => path.join(SRC, name));
    const offenders = publicRoots
      .flatMap((root) => sourceFiles(root))
      .filter((file) => !file.includes(`${path.sep}admin${path.sep}`))
      .filter((file) => !/\.spec\.tsx?$/.test(file))
      .filter((file) => /conflict-diff/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file));

    expect(offenders).toEqual([]);
  });
});
