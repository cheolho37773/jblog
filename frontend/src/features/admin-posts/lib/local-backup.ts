import { coerceFields, EMPTY_FIELDS, type EditorFields } from './editor-fields';

// 에디터 로컬 백업 (지시서 M3-11 규약 6, 프론트 §7.3). 서버 저장과 별개로 입력 내용을 브라우저에 남겨,
// 탭이 닫히거나 저장이 실패해도 다시 열 때 복원할 수 있게 한다. 값은 { savedAt, fields }만 담는다(토큰·쿠키 없음).
// 저장소를 쓸 수 없는 환경(사생활 보호 모드·용량 초과·접근 거부)에서도 에디터가 멈추지 않도록 모든 접근을 감싼다.

export type BackupId = number | 'new';

export interface Backup {
  savedAt: string;
  fields: EditorFields;
}

const KEY_PREFIX = 'draft:';

export function backupKey(id: BackupId): string {
  return `${KEY_PREFIX}${id}`;
}

/** window.localStorage에 닿는 것 자체가 던질 수 있다(SecurityError). 쓸 수 없으면 undefined. */
function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function attempt<T>(action: (store: Storage) => T): T | undefined {
  try {
    const store = storage();
    return store ? action(store) : undefined;
  } catch {
    return undefined;
  }
}

function parseBackup(raw: string | null | undefined): Backup | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { savedAt, fields } = parsed as { savedAt?: unknown; fields?: unknown };
    if (typeof fields !== 'object' || fields === null) return null;
    return {
      savedAt: typeof savedAt === 'string' ? savedAt : '',
      fields: coerceFields(fields, EMPTY_FIELDS),
    };
  } catch {
    return null;
  }
}

export function readBackup(id: BackupId): Backup | null {
  return parseBackup(attempt((store) => store.getItem(backupKey(id))));
}

/** 백업 원문을 그대로 읽는다(복원할 때 빠진 필드를 서버 값으로 채우려고). */
export function readBackupFields(id: BackupId): unknown {
  const raw = attempt((store) => store.getItem(backupKey(id)));
  if (!raw) return undefined;
  try {
    return (JSON.parse(raw) as { fields?: unknown }).fields;
  } catch {
    return undefined;
  }
}

export function writeBackup(id: BackupId, fields: EditorFields, savedAt: string): void {
  const backup: Backup = { savedAt, fields };
  attempt((store) => store.setItem(backupKey(id), JSON.stringify(backup)));
}

export function clearBackup(id: BackupId): void {
  attempt((store) => store.removeItem(backupKey(id)));
}

/** 새 글이 생성되면 draft:new 백업을 draft:<id>로 옮긴다. 옮길 것이 없으면 아무것도 하지 않는다. */
export function moveBackup(from: 'new', to: number): void {
  attempt((store) => {
    const raw = store.getItem(backupKey(from));
    if (raw === null) return;
    store.setItem(backupKey(to), raw);
    store.removeItem(backupKey(from));
  });
}
