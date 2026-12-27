// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M4-10b ① 선작성: 공용으로 옮긴 모듈의 자리 (지시서 동작 규약 28·29). codemirror-import-boundary.spec.ts와 같은 정적 검사다.
 * 옛 자리에 다시 내보내는 파일을 남기지 않고, 뽑은 함수를 원래 파일이 다시 정의하지 않는다.
 */

const SRC = path.resolve(import.meta.dirname, '../src');
const exists = (file: string) => fs.existsSync(path.join(SRC, file));
const read = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8');

describe('옮긴 모듈의 자리 (규약 29)', () => {
  it('새 자리에 모두 있다', () => {
    const expected = [
      'lib/slug-rules.ts',
      'lib/calendar-date.ts',
      'lib/text-length.ts',
      'components/admin/use-unload-warning.ts',
      'components/admin/use-leave-guard.ts',
      'components/markdown-editor/ImageInsertionDialog.tsx',
    ];

    expect(expected.filter((file) => !exists(file))).toEqual([]);
  });

  it('옛 자리의 파일과 쓰지 않는 준비 중 화면이 없다', () => {
    const removed = [
      'features/admin-posts/lib/slug-rules.ts',
      'features/admin-profile/lib/use-unload-warning.ts',
      'components/admin/ComingSoon.tsx',
    ];

    expect(removed.filter(exists)).toEqual([]);
  });

  it('원래 파일이 뽑은 함수를 다시 정의하지 않는다', () => {
    const definesLength = /(?:const|function)\s+lengthOf\b/;
    const definesDate = /(?:const|function)\s+isCalendarDate\b/;

    expect(read('features/admin-experiences/lib/experience-form.ts')).not.toMatch(definesLength);
    expect(read('features/admin-experiences/lib/experience-form.ts')).not.toMatch(definesDate);
    expect(read('lib/media/media-url.ts')).not.toMatch(definesLength);
    expect(read('features/admin-profile/lib/profile-form.ts')).not.toMatch(definesLength);
    expect(read('features/admin-posts/components/PostEditor.tsx')).not.toMatch(
      /function\s+ImageDialog\b/,
    );
  });
});

describe('편집 화면은 동적으로만 불러온다 (규약 28)', () => {
  it('ProjectEditorLoader는 ProjectEditor를 import()로만 부르고 ssr을 끈다', () => {
    const source = read('features/admin-projects/components/ProjectEditorLoader.tsx');

    expect(source).toMatch(/import\(\s*['"]\.\/ProjectEditor['"]\s*\)/);
    expect(source).not.toMatch(/from\s+['"]\.\/ProjectEditor['"]/);
    expect(source).toMatch(/ssr:\s*false/);
    expect(source).toContain('에디터를 불러오고 있습니다…');
  });
});
