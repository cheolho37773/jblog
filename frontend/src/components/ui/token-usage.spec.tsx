import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { Button } from './Button';
import { Input } from './Input';

// variant이 "서로 다르다"만으로는 임시 색(Tailwind 기본 팔레트)으로 돌아가는 회귀를 못 잡는다.
// 글자·배경 짝이 M1-08 토큰(대비가 검증된 값)을 쓰는지 직접 고정한다.

const COMPONENTS_DIR = path.resolve(import.meta.dirname, '..');
// Tailwind 기본 팔레트 색 유틸: white·black·red-500 등. 토큰 유틸(text-on-primary 등)과 겹치지 않는다.
const DEFAULT_PALETTE_COLOR =
  /\b(?:bg|text|border|ring|outline|fill|stroke|from|to|via|divide|placeholder)-(?:white|black|(?:red|gray|zinc|slate|neutral|stone|blue|green|yellow|orange|pink|purple|indigo)-\d{2,3})\b/;

function sourceFilesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFilesUnder(full);
    return /\.tsx?$/.test(name) && !/\.(spec|test|unit\.test)\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('Atom 색 토큰 사용 (M1-08)', () => {
  it('Button primary는 primary-strong 배경 + on-primary 글자이다', () => {
    render(<Button variant="primary">버튼</Button>);
    const className = screen.getByRole('button').className;

    expect(className).toMatch(/bg-primary-strong/);
    expect(className).toMatch(/text-on-primary/);
  });

  it('Button icon은 icon-button-bg 배경 + on-primary 아이콘이다', () => {
    render(<Button variant="icon" aria-label="메뉴" />);
    const className = screen.getByRole('button').className;

    expect(className).toMatch(/bg-icon-button-bg/);
    expect(className).toMatch(/text-on-primary/);
  });

  it('Badge solid는 primary-strong + on-primary, soft 글자는 primary-text이다', () => {
    render(
      <>
        <Badge variant="solid">solid</Badge>
        <Badge variant="soft">soft</Badge>
      </>,
    );

    expect(screen.getByText('solid').className).toMatch(/bg-primary-strong/);
    expect(screen.getByText('solid').className).toMatch(/text-on-primary/);
    expect(screen.getByText('soft').className).toMatch(/text-primary-text/);
  });

  it('Input 오류는 danger 토큰(글자·테두리)을 쓴다', () => {
    render(<Input label="이메일" error="오류 문구" />);

    expect(screen.getByText('오류 문구').className).toMatch(/text-danger/);
    expect(screen.getByLabelText('이메일').className).toMatch(/border-danger/);
  });

  it('Avatar 이니셜은 primary-strong 배경 + on-primary 글자이다', () => {
    render(<Avatar alt="홍길동" />);
    const initial = screen.getByText('홍');
    const classNames = `${initial.className} ${initial.parentElement?.className ?? ''}`;

    expect(classNames).toMatch(/bg-primary-strong/);
    expect(classNames).toMatch(/text-on-primary/);
  });

  it('src/components의 소스에 Tailwind 기본 팔레트 색(white·black·red-500 등)이 없다', () => {
    const files = sourceFilesUnder(COMPONENTS_DIR);
    expect(files.length).toBeGreaterThan(0);

    const offenders = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          DEFAULT_PALETTE_COLOR.test(line)
            ? [`${path.relative(COMPONENTS_DIR, file)}:${index + 1} ${line.trim()}`]
            : [],
        ),
    );
    expect(offenders).toEqual([]);
  });
});

// M4-U1: 관리자 전용 토큰(admin-*·status-*·login-*)은 관리자 화면에서만 쓴다.
// 왜: 공개 화면이 쓰면 공개 테마·번들 규칙이 관리자 토큰에 묶인다 (UI v0.6.18 §3.3-a, M4-U1 지시서 "거부·회귀").
// 접두사(bg-·text-·border-·rounded- 등)까지 맞춰, 같은 낱말이 다른 뜻으로 쓰인 코드(경로·data 속성·변수명)는 잡지 않는다.

const SRC_DIR = path.resolve(import.meta.dirname, '..', '..');
const ADMIN_ONLY_DIRS = [
  path.join(SRC_DIR, 'components', 'admin'),
  path.join(SRC_DIR, 'components', 'markdown-editor'), // 관리자 글 에디터 부품
  path.join(SRC_DIR, 'app', 'admin'),
  path.join(SRC_DIR, 'app', 'dev'), // 개발용 페이지: 관리자 부품 미리보기
];
const ADMIN_FEATURE_DIR_PREFIX = 'admin-'; // src/features/admin-*
const ADMIN_TOKEN_UTILITY =
  /(?<![\w-])(?:bg|text|border|rounded|ring|fill|stroke|from|to|via|divide|outline|shadow|decoration|placeholder|caret|accent)-(?:admin|status|login)-[a-z0-9]+(?:-[a-z0-9]+)*/g;

function findAdminTokenUtilities(source: string): string[] {
  return source.match(ADMIN_TOKEN_UTILITY) ?? [];
}

function isAdminOnlySource(file: string): boolean {
  if (ADMIN_ONLY_DIRS.some((dir) => file.startsWith(dir + path.sep))) return true;
  const featuresDir = path.join(SRC_DIR, 'features') + path.sep;
  if (!file.startsWith(featuresDir)) return false;
  return path.relative(featuresDir, file).startsWith(ADMIN_FEATURE_DIR_PREFIX);
}

describe('관리자 토큰 유틸 검사기 자체 점검 (M4-U1)', () => {
  it.each([
    ['bg-admin-canvas', 'bg-admin-canvas'],
    ['text-status-danger-text', 'text-status-danger-text'],
    ['text-login-title', 'text-login-title'],
    ['rounded-admin-control', 'rounded-admin-control'],
    ['border-admin-line', 'border-admin-line'],
    ['hover:bg-admin-active', 'bg-admin-active'],
    ['md:rounded-admin-panel', 'rounded-admin-panel'],
  ])('%s 사용을 잡는다', (usage, utility) => {
    expect(findAdminTokenUtilities(`<div className="p-4 ${usage} mt-2" />`)).toEqual([utility]);
  });

  it.each([
    "href: '/admin/posts'",
    'data-status-filter="admin"',
    "const adminStatus = 'login-required'",
    "const to-login = 'x'; const go-to-login-page = 1",
    'className="text-strong bg-surface rounded-lg"',
    'aria-label="admin-menu"',
    "router.push('/admin/login')",
  ])('다른 뜻의 비슷한 이름 %s은 잡지 않는다', (source) => {
    expect(findAdminTokenUtilities(source)).toEqual([]);
  });

  it('관리자 경로 판정: 관리자 폴더·admin-* 기능은 제외, 공개 폴더는 검사 대상이다', () => {
    expect(isAdminOnlySource(path.join(SRC_DIR, 'components', 'admin', 'ui', 'A.tsx'))).toBe(true);
    expect(isAdminOnlySource(path.join(SRC_DIR, 'app', 'admin', 'page.tsx'))).toBe(true);
    expect(isAdminOnlySource(path.join(SRC_DIR, 'features', 'admin-posts', 'x.tsx'))).toBe(true);
    expect(isAdminOnlySource(path.join(SRC_DIR, 'components', 'ui', 'Button.tsx'))).toBe(false);
    expect(isAdminOnlySource(path.join(SRC_DIR, 'components', 'layout', 'Header.tsx'))).toBe(false);
    expect(isAdminOnlySource(path.join(SRC_DIR, 'features', 'posts', 'PostCard.tsx'))).toBe(false);
  });
});

describe('공개 화면 코드의 관리자 토큰 사용 금지 (M4-U1)', () => {
  it('관리자가 아닌 소스(components/ui·layout, features/posts 등)가 admin-*·status-*·login-* 유틸을 쓰지 않는다', () => {
    const publicFiles = sourceFilesUnder(SRC_DIR).filter((file) => !isAdminOnlySource(file));
    expect(publicFiles.length, '검사할 공개 소스가 없다').toBeGreaterThan(0);

    const offenders = publicFiles.flatMap((file) =>
      findAdminTokenUtilities(readFileSync(file, 'utf8')).map(
        (utility) => `${path.relative(SRC_DIR, file)} ${utility}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
