// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M4-10a ① 선작성: `@codemirror/*`를 가져오는 소스는 `components/markdown-editor/`뿐이다 (지시서 동작 규약 5, 프론트 §7.3).
 * 편집기 코드가 공개 화면 번들에 들어가지 않게, 가져오는 곳을 한 폴더로 가둔다.
 * (빌드 산출물 검사는 기존 e2e/admin-public-bundle.spec.ts 방식이 맡는다. diff-import-boundary.spec.ts와 같은 방식의 정적 검사.)
 * 옛 자리(features/admin-posts)에 옮긴 파일이 다시 내보내기로 남아 있지 않은지도 함께 본다(규약 2).
 */

const SRC = path.resolve(import.meta.dirname, '../src');
const ALLOWED = path.join(SRC, 'components', 'markdown-editor') + path.sep;
const SOURCE_FILE = /\.(ts|tsx|mts|js|jsx|mjs)$/;

// from '@codemirror/view' · import '@codemirror/state' · import('@codemirror/lang-markdown') · require(...) · 묶음 이름 'codemirror'
const CODEMIRROR_IMPORT =
  /(?:from|import|require)\s*\(?\s*['"](?:@codemirror\/[^'"]+|codemirror)['"]/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return SOURCE_FILE.test(entry.name) ? [full] : [];
  });
}

const importsCodemirror = (file: string) => CODEMIRROR_IMPORT.test(fs.readFileSync(file, 'utf8'));

describe('@codemirror 패키지 import 경계', () => {
  it('검사 정규식이 import 형태를 모두 잡는다(거짓 통과 방지)', () => {
    for (const line of [
      "import { EditorView } from '@codemirror/view';",
      'import { EditorState } from "@codemirror/state";',
      "import * as md from '@codemirror/lang-markdown'",
      "const { history } = require('@codemirror/commands');",
      "const view = await import('@codemirror/view');",
      "import '@codemirror/language';",
      "import { basicSetup } from 'codemirror';",
    ]) {
      expect(CODEMIRROR_IMPORT.test(line), line).toBe(true);
    }
    for (const line of [
      "import { x } from './codemirror-theme';",
      "import x from '@/components/markdown-editor/MarkdownSourceInput';",
      "import x from 'codemirror-like';",
      '// @codemirror/view 는 여기서만 쓴다',
    ]) {
      expect(CODEMIRROR_IMPORT.test(line), line).toBe(false);
    }
  });

  it('src 소스 파일을 실제로 훑는다(빈 목록이면 검사가 의미 없다)', () => {
    expect(sourceFiles(SRC).length).toBeGreaterThan(100);
  });

  it('components/markdown-editor/ 안에는 @codemirror를 가져오는 파일이 실제로 있다(폴더가 비어도 통과하는 것 방지)', () => {
    expect(fs.existsSync(ALLOWED), 'components/markdown-editor/ 폴더').toBe(true);
    expect(sourceFiles(ALLOWED).filter(importsCodemirror).length).toBeGreaterThan(0);
  });

  it('components/markdown-editor/ 밖의 소스(공개 사이트·관리자 기능·app)는 @codemirror를 가져오지 않는다', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => !file.startsWith(ALLOWED))
      .filter(importsCodemirror)
      .map((file) => path.relative(SRC, file));

    expect(offenders).toEqual([]);
  });

  it('옮긴 파일을 옛 자리(features/admin-posts)에 다시 내보내는 파일로도 남기지 않는다', () => {
    const adminPosts = path.join(SRC, 'features', 'admin-posts');
    const moved = [
      'components/MarkdownSourceInput.tsx',
      'components/EditorToolbar.tsx',
      'components/ImageLayoutPanel.tsx',
      'components/MarkdownPreview.tsx',
      'hooks/use-image-insertion.ts',
      'lib/markdown-commands.ts',
      'actions/render-preview.ts',
      'actions/render-preview-action.ts',
      'actions/preview-limits.ts',
      'actions/preview-result.ts',
    ];

    const leftovers = moved.filter((file) => fs.existsSync(path.join(adminPosts, file)));

    expect(leftovers).toEqual([]);
  });

  it('새 자리에 옮긴 파일이 모두 있다', () => {
    const expected = [
      'components/markdown-editor/MarkdownSourceInput.tsx',
      'components/markdown-editor/EditorToolbar.tsx',
      'components/markdown-editor/ImageLayoutPanel.tsx',
      'components/markdown-editor/MarkdownPreview.tsx',
      'components/markdown-editor/use-image-insertion.ts',
      'components/markdown-editor/MarkdownBodyEditor.tsx',
      'lib/markdown-editor/markdown-commands.ts',
      'lib/markdown-preview/render-preview.ts',
      'lib/markdown-preview/render-preview-action.ts',
      'lib/markdown-preview/preview-limits.ts',
      'lib/markdown-preview/preview-result.ts',
    ];

    const missing = expected.filter((file) => !fs.existsSync(path.join(SRC, file)));

    expect(missing).toEqual([]);
  });
});
