import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * M3-11 ① 선작성: 로컬 백업 local-backup (지시서 동작 규약 6, 프론트 §7.3).
 * 키 `draft:<id>`(새 글 `draft:new`), 값은 `{ savedAt, fields }` JSON. localStorage가 던져도 예외를 내지 않는다.
 * 구현 전이라 동적 import 한다.
 */

interface EditorFields {
  title: string;
  slug: string;
  contentMd: string;
  excerpt: string;
  coverImageUrl: string;
  categoryId: number | null;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  isFeatured: boolean;
}
type BackupId = number | 'new';
interface Backup {
  savedAt: unknown;
  fields: EditorFields;
}
interface LocalBackupModule {
  backupKey(id: BackupId): string;
  readBackup(id: BackupId): Backup | null | undefined;
  writeBackup(id: BackupId, fields: EditorFields, savedAt: unknown): void;
  clearBackup(id: BackupId): void;
  moveBackup(from: 'new', to: number): void;
}

async function loadBackup(): Promise<LocalBackupModule> {
  const path = './local-backup';
  const loaded = (await import(/* @vite-ignore */ path)) as Partial<LocalBackupModule>;
  for (const name of ['backupKey', 'readBackup', 'writeBackup', 'clearBackup', 'moveBackup']) {
    if (typeof loaded[name as keyof LocalBackupModule] !== 'function') {
      throw new Error(`${name}이 없다`);
    }
  }
  return loaded as LocalBackupModule;
}

const POST_ID = 42;
const SAVED_AT = '2026-12-03T01:05:00.000Z';
const FIELDS: EditorFields = {
  title: '백업 제목',
  slug: 'backup-slug',
  contentMd: '## 백업 본문',
  excerpt: '',
  coverImageUrl: '',
  categoryId: null,
  tags: ['태그'],
  seoTitle: '',
  seoDescription: '',
  isFeatured: false,
};

const storedJson = (key: string) => {
  const raw = window.localStorage.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
};

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('backupKey', () => {
  it('글 id는 draft:<id>, 새 글은 draft:new 다', async () => {
    const { backupKey } = await loadBackup();

    expect(backupKey(POST_ID)).toBe('draft:42');
    expect(backupKey('new')).toBe('draft:new');
  });
});

describe('writeBackup·readBackup·clearBackup', () => {
  it('{ savedAt, fields } JSON으로 저장하고 그대로 읽는다(다른 값은 넣지 않는다)', async () => {
    const { writeBackup, readBackup } = await loadBackup();

    writeBackup(POST_ID, FIELDS, SAVED_AT);

    const stored = storedJson('draft:42');
    expect(Object.keys(stored ?? {}).sort()).toEqual(['fields', 'savedAt']);
    expect(stored?.fields).toEqual(FIELDS);
    expect(readBackup(POST_ID)).toEqual({ savedAt: SAVED_AT, fields: FIELDS });
  });

  it('새 글은 draft:new 에 저장한다', async () => {
    const { writeBackup } = await loadBackup();

    writeBackup('new', FIELDS, SAVED_AT);

    expect(storedJson('draft:new')?.fields).toEqual(FIELDS);
  });

  it('백업이 없거나 JSON이 깨졌으면 null(또는 undefined)이고 던지지 않는다', async () => {
    const { readBackup } = await loadBackup();
    window.localStorage.setItem('draft:7', '{not json');

    expect(readBackup(POST_ID) ?? null).toBeNull();
    expect(readBackup(7) ?? null).toBeNull();
  });

  it('clearBackup은 그 글의 백업만 지운다', async () => {
    const { writeBackup, clearBackup } = await loadBackup();
    writeBackup(POST_ID, FIELDS, SAVED_AT);
    writeBackup('new', FIELDS, SAVED_AT);

    clearBackup(POST_ID);

    expect(window.localStorage.getItem('draft:42')).toBeNull();
    expect(window.localStorage.getItem('draft:new')).not.toBeNull();
  });
});

describe('moveBackup', () => {
  it('draft:new 를 draft:<id> 로 옮기고 draft:new 는 지운다', async () => {
    const { writeBackup, moveBackup } = await loadBackup();
    writeBackup('new', FIELDS, SAVED_AT);

    moveBackup('new', POST_ID);

    expect(window.localStorage.getItem('draft:new')).toBeNull();
    expect(storedJson('draft:42')).toEqual({ savedAt: SAVED_AT, fields: FIELDS });
  });

  it('옮길 백업이 없으면 아무것도 만들지 않는다', async () => {
    const { moveBackup } = await loadBackup();

    moveBackup('new', POST_ID);

    expect(window.localStorage.getItem('draft:42')).toBeNull();
  });
});

describe('localStorage를 쓸 수 없어도 예외를 내지 않는다', () => {
  it('getItem·setItem·removeItem이 던져도 모든 함수가 조용히 끝난다', async () => {
    const backup = await loadBackup();
    const quota = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(quota);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quota);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(quota);

    expect(() => backup.writeBackup(POST_ID, FIELDS, SAVED_AT)).not.toThrow();
    expect(backup.readBackup(POST_ID) ?? null).toBeNull();
    expect(() => backup.clearBackup(POST_ID)).not.toThrow();
    expect(() => backup.moveBackup('new', POST_ID)).not.toThrow();
  });

  it('window.localStorage 접근 자체가 던져도(SecurityError) 조용히 끝난다', async () => {
    const backup = await loadBackup();
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });

    try {
      expect(() => backup.writeBackup(POST_ID, FIELDS, SAVED_AT)).not.toThrow();
      expect(backup.readBackup(POST_ID) ?? null).toBeNull();
      expect(() => backup.clearBackup(POST_ID)).not.toThrow();
      expect(() => backup.moveBackup('new', POST_ID)).not.toThrow();
    } finally {
      // jsdom은 localStorage를 prototype에 둘 수 있다. 원래 자기 속성이 없었으면 덮은 것만 지운다.
      if (original) Object.defineProperty(window, 'localStorage', original);
      else Reflect.deleteProperty(window, 'localStorage');
    }
  });
});
