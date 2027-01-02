import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// M3-01 환경변수 계약: 새 이름이 .env.example 에 있고, 비밀값은 비어 있다 (개요 §6·§6-b).
// 실제 값이 든 .env 는 읽지 않는다. 예시 파일만 읽는다.

const BACKEND_EXAMPLE = resolve(__dirname, '../.env.example');
const FRONTEND_EXAMPLE = resolve(__dirname, '../../frontend/.env.example');

const BACKEND_NAMES = [
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GITHUB_CALLBACK_URL',
  'ADMIN_GITHUB_ID',
  'UPLOAD_DIR',
  'PUBLIC_UPLOAD_BASE_URL',
  'WEB_REVALIDATE_URL',
  'REVALIDATE_SECRET',
  'FEATURE_REACTIONS',
  'VISITOR_HASH_SALT',
];
const FRONTEND_NAMES = ['JWT_ACCESS_SECRET', 'REVALIDATE_SECRET', 'JBLOG_DEV_ALLOWED_ORIGINS'];
// 값을 적으면 안 되는 이름(이름과 설명만).
const MUST_BE_EMPTY = [
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'REVALIDATE_SECRET',
  'VISITOR_HASH_SALT',
];
const URL_EXAMPLES: Record<string, string> = {
  GITHUB_CALLBACK_URL: 'http://localhost:3000/api/auth/github/callback',
  WEB_REVALIDATE_URL: 'http://localhost:3000/internal/revalidate',
};

// 주석·빈 줄을 뺀 NAME=value 목록. 주석 처리된 선택 변수(# NAME=)도 이름으로 인정한다.
function parseExample(path: string): { active: Map<string, string>; declared: Set<string> } {
  const active = new Map<string, string>();
  const declared = new Set<string>();
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    const line = raw.trim();
    const commented = line.startsWith('#');
    const match = /^#?\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    declared.add(match[1] as string);
    if (!commented) active.set(match[1] as string, (match[2] ?? '').trim());
  }
  return { active, declared };
}

describe('M3-01 환경변수 계약: .env.example', () => {
  const backend = parseExample(BACKEND_EXAMPLE);
  const frontend = parseExample(FRONTEND_EXAMPLE);

  it.each(BACKEND_NAMES)('backend/.env.example 에 %s 이름이 있다', (name) => {
    expect(backend.declared.has(name)).toBe(true);
  });

  it.each(FRONTEND_NAMES)('frontend/.env.example 에 %s 이름이 있다', (name) => {
    expect(frontend.declared.has(name)).toBe(true);
  });

  it.each(MUST_BE_EMPTY)('비밀·식별 값 %s 는 두 예시 파일 어디서도 값이 비어 있다', (name) => {
    for (const file of [backend, frontend]) {
      if (file.active.has(name))
        expect({ name, value: file.active.get(name) }).toEqual({ name, value: '' });
    }
  });

  it.each(Object.entries(URL_EXAMPLES))(
    '%s 의 예시 값은 로컬 URL(%s) 이거나 비어 있다',
    (name, example) => {
      const value = backend.active.get(name);
      expect([example, '', undefined]).toContain(value);
    },
  );

  // M6-01: 예시를 그대로 써도 비밀값 없이 기동해야 하므로 기능은 꺼 둔다.
  it('FEATURE_REACTIONS 의 예시 값은 false 다', () => {
    expect(backend.active.get('FEATURE_REACTIONS')).toBe('false');
  });

  it('ADMIN_GITHUB_ID 는 비어 있거나 숫자 ID 형식이다', () => {
    expect(backend.active.get('ADMIN_GITHUB_ID') ?? '').toMatch(/^\d*$/);
  });
});
