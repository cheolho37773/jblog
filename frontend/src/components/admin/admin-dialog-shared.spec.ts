import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// M4-U9b 규약 1·3·7: 관리자 대화상자가 옛 버튼·입력칸을 더 이상 쓰지 않고, 되풀이되는 창 상자·버튼 줄을 한 번만 둔다.
// 화면에 그려진 모양은 e2e/admin-dialogs.spec.ts가 본다. 여기서는 "공통 부품·상수로 한 번만 둔다"는 소스 구조만 본다.
// 가정(지시서에 숫자가 없어 정한 것): 창 상자 클래스(`backdrop:bg-overlay`)를 가진 관리자 파일은 공통 정의 하나와
// 모양이 다른 미디어 상세 창(화면을 채우는 창) 하나까지만 허용한다. 되풀이되던 버튼 줄(`justify-end gap-2`)은 창 파일 가운데 한 곳만 가질 수 있다.

const SRC = path.resolve(process.cwd(), 'src');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.(spec|unit\.test)\./.test(entry.name) ? [full] : [];
  });
}

const adminFiles = [
  ...sourceFiles(path.join(SRC, 'components/admin')),
  ...fs
    .readdirSync(path.join(SRC, 'features'))
    .filter((name) => name.startsWith('admin-'))
    .flatMap((name) => sourceFiles(path.join(SRC, 'features', name))),
];
const read = (file: string) => fs.readFileSync(file, 'utf8');
const relative = (file: string) => path.relative(SRC, file);

/** 옛 버튼·입력칸을 쓰던 창·배너 파일(지시서 "지금 상태" 목록). 로그인 패널은 M4-U2에서 정한 모양이라 대상이 아니다. */
const MIGRATED = [
  'features/admin-categories/components/CategoryDeleteDialog.tsx',
  'features/admin-categories/components/CategoryFormDialog.tsx',
  'features/admin-experiences/components/ExperienceFormDialog.tsx',
  'features/admin-tech-stacks/components/TechStackFormDialog.tsx',
  'features/admin-tech-stacks/components/LogoSearchField.tsx',
  'features/admin-posts/components/FormDialog.tsx',
  'features/admin-posts/components/SlugChangeDialog.tsx',
  'features/admin-posts/components/ConflictDialog.tsx',
  'features/admin-posts/components/ForcePublishDialog.tsx',
  'features/admin-posts/components/PublishDialog.tsx',
  'components/admin/ConfirmDialog.tsx',
  'components/admin/ImagePickerDialog.tsx',
  'components/admin/RevalidateFailureBanner.tsx',
  'components/markdown-editor/ImageLayoutPanel.tsx',
];

describe('관리자 창·배너는 옛 버튼·입력칸을 쓰지 않는다 (규약 1·3)', () => {
  it.each(MIGRATED)('%s: components/ui/Button·Input을 직접 쓰지 않는다', (file) => {
    const source = read(path.join(SRC, file));

    expect(source).not.toMatch(/from '@\/components\/ui\/(Button|Input)'/);
  });

  it.each(MIGRATED)('%s: 옛 입력칸 모양(bg-input-bg·DIALOG_INPUT_CLASS)이 없다', (file) => {
    const source = read(path.join(SRC, file));

    expect(source).not.toMatch(/bg-input-bg/);
    expect(source).not.toMatch(/DIALOG_INPUT_CLASS/);
  });

  it('로그인 패널은 이번 작업의 대상이 아니다(M4-U2에서 정한 모양 그대로)', () => {
    const source = read(path.join(SRC, 'features/admin-auth/components/LoginPanel.tsx'));

    expect(source).toMatch(/components\/ui\/(Button|Input)/);
  });
});

describe('되풀이되는 창 상자·버튼 줄은 한 번만 둔다 (규약 7)', () => {
  it('창 상자 클래스(backdrop:bg-overlay)를 가진 관리자 파일은 공통 정의와 미디어 상세 창, 둘 이하다', () => {
    const owners = adminFiles
      .filter((file) => read(file).includes('backdrop:bg-overlay'))
      .map(relative);

    expect(owners.length, `창 상자 클래스가 흩어져 있다: ${owners.join(', ')}`).toBeLessThanOrEqual(
      2,
    );
  });

  it('창 파일 가운데 취소·확정 버튼 줄(justify-end gap-2)은 한 곳에만 있다', () => {
    const owners = adminFiles
      .filter((file) => {
        const source = read(file);
        return source.includes('<dialog') && source.includes('justify-end gap-2');
      })
      .map(relative);

    expect(owners.length, `버튼 줄이 흩어져 있다: ${owners.join(', ')}`).toBeLessThanOrEqual(1);
  });
});
