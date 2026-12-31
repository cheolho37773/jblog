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

/**
 * M4-U7 ① 선작성: 프로젝트 화면이 다른 기능 폴더를 import하지 못하므로 함께 쓰는 것을 공용 자리로 옮긴다 (지시서 "옮기는 것", 규약 12).
 * 파일 내용은 import 경로와 export 말고 바꾸지 않는다(동작은 옮긴 spec이 그대로 본다).
 */
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(dir, entry.name);
    return entry.isDirectory() ? walk(relative) : [relative];
  });
const sourcesIn = (dir: string) =>
  walk(dir).filter((file) => /\.tsx?$/.test(file) && !/\.spec\.tsx?$/.test(file));

describe('M4-U7 공용으로 옮긴 모듈의 자리', () => {
  it('새 자리에 모두 있다', () => {
    const expected = [
      'lib/tech-icons/tech-icon-actions.ts',
      'lib/tech-icons/tech-icon-actions.spec.ts',
      'lib/tech-icons/tech-icon-result.ts',
      'lib/tech-icons/use-tech-icon-lookup.ts',
      'lib/tech-icons/use-tech-icon-lookup.spec.tsx',
      'components/admin/TechLogo.tsx',
      'components/admin/ui/PanelCard.tsx',
      'components/admin/ui/input-class.ts',
      'features/admin-projects/components/ProjectCardList.tsx',
    ];

    expect(expected.filter((file) => !exists(file))).toEqual([]);
  });

  it('옛 자리의 파일과 쓰지 않게 된 표·체크박스 부품이 없다', () => {
    const removed = [
      'features/admin-tech-stacks/actions/tech-icon-actions.ts',
      'features/admin-tech-stacks/actions/tech-icon-actions.spec.ts',
      'features/admin-tech-stacks/actions/tech-icon-result.ts',
      'features/admin-tech-stacks/lib/use-tech-icon-lookup.ts',
      'features/admin-tech-stacks/lib/use-tech-icon-lookup.spec.tsx',
      'features/admin-tech-stacks/components/TechLogo.tsx',
      'features/admin-projects/components/ProjectTable.tsx',
      'features/admin-projects/components/CheckboxField.tsx',
    ];

    expect(removed.filter(exists)).toEqual([]);
  });

  it('panel-fields.tsx는 PanelCard와 INPUT_CLASS를 다시 정의하지 않고 공용 것을 쓴다', () => {
    const source = read('features/admin-posts/components/panel-fields.tsx');

    expect(source).not.toMatch(/(?:function|const)\s+PanelCard\b/);
    expect(source).not.toMatch(/(?:const|let)\s+INPUT_CLASS\s*=/);
  });

  it('input-class.ts는 ADMIN_INPUT_CLASS를 내보내고 FormField가 그것을 쓴다', () => {
    expect(read('components/admin/ui/input-class.ts')).toMatch(
      /export\s+const\s+ADMIN_INPUT_CLASS\b/,
    );
    expect(read('components/admin/FormField.tsx')).toContain('ADMIN_INPUT_CLASS');
  });

  it('FormField에서 prefix가 사라졌다(쓰는 곳이 없다)', () => {
    expect(read('components/admin/FormField.tsx')).not.toMatch(/\bprefix\b/);
    for (const file of sourcesIn('features')) {
      expect(read(file), file).not.toMatch(/\bprefix=\{?['"]\/projects\//);
    }
  });

  it('옛 자리를 가리키는 import가 어디에도 없다', () => {
    const movedTechIcons =
      /admin-tech-stacks\/(actions\/tech-icon-(actions|result)|lib\/use-tech-icon-lookup|components\/TechLogo)/;
    const movedPanelParts =
      /\{[^}]*\b(PanelCard|INPUT_CLASS)\b[^}]*\}\s*from\s*['"][^'"]*panel-fields['"]/;
    const files = ['app', 'components', 'features', 'lib'].flatMap(sourcesIn);

    expect(files.filter((file) => movedTechIcons.test(read(file)))).toEqual([]);
    expect(files.filter((file) => movedPanelParts.test(read(file)))).toEqual([]);
  });

  it('프로젝트 화면은 다른 기능 폴더(admin-posts·admin-tech-stacks)를 import하지 않는다', () => {
    const offenders = sourcesIn('features/admin-projects').filter((file) =>
      /from\s+['"]@\/features\/(?!admin-projects\b)/.test(read(file)),
    );

    expect(offenders).toEqual([]);
  });

  it('로고 조회·표시는 기술스택 화면이 쓰던 것과 같은 공용 모듈이다(프로젝트 화면이 따로 만들지 않는다)', () => {
    const logoUses = sourcesIn('features/admin-projects').filter((file) =>
      /TechLogo|useTechIconLookup/.test(read(file)),
    );

    expect(logoUses.length).toBeGreaterThan(0);
    for (const file of logoUses) {
      expect(read(file), file).toMatch(
        /@\/components\/admin\/TechLogo|@\/lib\/tech-icons\/use-tech-icon-lookup/,
      );
    }
  });
});
