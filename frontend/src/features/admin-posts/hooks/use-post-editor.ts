'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  changedFieldNames,
  coerceFields,
  EDITOR_FIELD_NAMES,
  EMPTY_FIELDS,
  fieldsFromDetail,
  modeOf,
  sameFields,
  type AdminPost,
  type AdminPostDetail,
  type EditorFields,
  type EditorMode,
  type PostDraft,
} from '../lib/editor-fields';
import { failureMessage, isConflictFailure, isSignedOutFailure } from '../lib/error-messages';
import {
  clearBackup,
  moveBackup,
  readBackupFields,
  writeBackup,
  type BackupId,
} from '../lib/local-backup';
import {
  conflictFrom,
  conflictViewOf,
  FORCE_PUBLISH_CODE,
  useConflictState,
  type ConflictOrigin,
  type PendingConflict,
} from './use-conflict-resolution';
import {
  discardDraft,
  fetchPostDetail,
  publishDraft,
  publishPost,
  sendSaveRequest,
} from '../lib/post-api';
import {
  leavePublishFailure,
  takePublishFailure,
  type PublishFailureNotice,
} from '../lib/publish-failure-handoff';
import { buildSaveRequest } from '../lib/save-request';
import { useInstantFields, type InstantPostResult } from './use-instant-fields';
import { useUnpublish } from './use-unpublish';

// 에디터의 서버 저장·자동저장·로컬 백업·발행 흐름 (지시서 M3-11 규약 3~9, 프론트 §7.3).
// 화면(PostEditor)은 이 훅이 돌려주는 상태와 동작만 쓴다. 발행 글의 즉시 반영 필드(use-instant-fields)와
// 비공개 전환(use-unpublish)은 따로 두고, 이 훅의 요청 직렬화·잠금·다시 시작 도구를 넘겨 같은 규칙으로 돌린다(M3-12b2).
//
// 저장 규칙 요약
// - 서버에 저장되지 않은 변경이 생기면 그때부터 30초 뒤 저장한다(입력이 계속돼도 미루지 않는다).
// - 서버 요청(저장·발행·폐기·즉시 반영·비공개)은 한 번에 하나만 보낸다. 진행 중에 들어온 저장 요청은 버리고, 끝난 뒤 남은 변경이 있으면 다시 30초를 센다.
// - 409는 다른 곳에서 글이 바뀐 것이므로 자동저장을 멈추고 충돌 확인창을 연다(M3-12b1). 사용자가 고르기 전에는
//   다시 보내지 않는다. 409 본문에 서버 상태(latest)가 없으면 문구로만 알린다. 그 밖의 실패는 알리고, 다음 변경 때 다시 시도한다.

export const AUTOSAVE_DELAY_MS = 30_000;
export const BACKUP_DEBOUNCE_MS = 2_000;

/** 서버가 알고 있는 글 상태. saved는 그 내용을 편집 필드 모양으로 바꾼 값(변경 비교·백업 비교 기준)이다. */
export interface ServerSnapshot {
  mode: EditorMode;
  postId: number | null;
  /** 지금 아는 공개본. 그 version은 즉시 반영·비공개·발행 요청의 expectedVersion이다. */
  post: AdminPost | null;
  /**
   * 편집 내용의 기준 공개본 version: 작업본이 없을 때 첫 작업본 생성의 expectedPostVersion(백엔드 §5.1 "편집을 시작할 때
   * 불러온 공개본 version"). post.version과 따로 두는 이유: 즉시 반영 충돌로 post만 최신이 되어도 내 편집은 여전히 옛 본문
   * 기준이다. 이 값까지 올리면 다른 탭이 바꾼 공개본을 서버가 POST_CHANGED로 막지 못해 비교 없이 덮어쓴다(M3-12b2 Codex r2).
   * 불러오기·저장 성공·서버 응답으로 다시 시작할 때만 post.version과 같아진다.
   */
  contentBaseVersion: number | null;
  draft: PostDraft | null;
  saved: EditorFields;
}

export type LoadState = 'loading' | 'ready' | 'missing' | 'failed';
/** 편집을 잠그는 서버 작업(판정 8). 응답으로 편집을 다시 시작하므로 그동안의 입력은 받지 않는다. */
export type LockingPhase = 'publishing' | 'discarding' | 'unpublishing';
type SaveTrigger = 'auto' | 'manual' | 'publish';
type Timer = ReturnType<typeof setTimeout> | undefined;
/** 서버 응답으로 다시 시작할 때 로컬 백업: 폐기는 입력을 버리는 것이 의도라 지우고(drop), 그 밖에는 남겨 복원 안내를 띄운다(offer). */
export type BackupOnRestart = 'drop' | 'offer';

/** 발행·폐기·비공개 요청의 충돌 출처와 다시 시작할 때의 백업 규칙. 생략하면 잠금 단계(phase)에 맞는 기본값. */
export interface PostActionOptions {
  origin?: ConflictOrigin;
  backup?: BackupOnRestart;
}

const NEW_POST_SNAPSHOT: ServerSnapshot = {
  mode: 'new',
  postId: null,
  post: null,
  contentBaseVersion: null,
  draft: null,
  saved: EMPTY_FIELDS,
};

const HTTP_NOT_FOUND = 404;
const TITLE_REQUIRED_FOR_PUBLISH = '제목을 입력해야 발행할 수 있습니다.';

function snapshotOf(detail: AdminPostDetail): ServerSnapshot {
  return {
    mode: modeOf(detail.post),
    postId: detail.post.id,
    post: detail.post,
    // 서버 상태 그대로 편집을 (다시) 시작하므로 편집 내용의 기준도 이 공개본이다.
    contentBaseVersion: detail.post.version,
    draft: detail.draft,
    saved: fieldsFromDetail(detail),
  };
}

const backupIdOf = (snapshot: ServerSnapshot): BackupId => snapshot.postId ?? 'new';

/**
 * 저장 요청에 실을 공개본 version. 발행 글의 첫 작업본 생성은 편집 내용의 기준(contentBaseVersion)을 보내고,
 * 초안 PATCH는 지금 공개본 version을 보낸다(초안에는 즉시 반영이 없어 둘이 늘 같다).
 */
function saveBaseVersionOf(snapshot: ServerSnapshot): number | undefined {
  if (snapshot.mode === 'revision') return snapshot.contentBaseVersion ?? undefined;
  return snapshot.post?.version;
}

/**
 * 즉시 반영 뒤 편집 내용의 기준 version(Codex r2). 충돌의 latest는 다른 곳의 변경이라 기준을 그대로 둔다:
 * 다음 첫 작업본 저장이 POST_CHANGED로 M3-12b1 비교·선택을 거친다. 내 요청의 성공은 보낸 version이 기준과 같았을 때만
 * 함께 올린다(그 사이 공개본에 더해진 것은 내 즉시 반영뿐이라 편집 기준이 그대로 유효하다). 다르면 앞선 충돌로 이미
 * 벌어진 것이라 그대로 둔다.
 */
function contentBaseAfter(base: number | null, result: InstantPostResult): number | null {
  if (result.source === 'latest') return base;
  return base === result.sentVersion ? result.post.version : base;
}

/** 발행·폐기·비공개 요청의 충돌이 어디서 났는지. 폐기 중 충돌은 [내 버전 적용]을 막는다(M3-12b1 규약 8). */
const DEFAULT_ORIGINS: Record<LockingPhase, ConflictOrigin> = {
  publishing: 'publish',
  discarding: 'discard',
  unpublishing: 'unpublish',
};

/**
 * 저장 응답을 받았을 때 화면 값을 맞춘다. 요청을 보낸 뒤 사용자가 고치지 않은 필드만 서버 값으로 바꾼다
 * (예: 비운 slug를 서버가 제목으로 채운 경우). 그사이 고친 필드는 그대로 두어 입력을 잃지 않는다.
 */
function mergeServerValues(current: EditorFields, sent: EditorFields, server: EditorFields) {
  const editedSinceSend = new Set(changedFieldNames(current, sent));
  const entries = EDITOR_FIELD_NAMES.map((name) => [
    name,
    editedSinceSend.has(name) ? current[name] : server[name],
  ]);
  return Object.fromEntries(entries) as EditorFields;
}

/** 발행 글(revision)에서 slug·Featured는 즉시 반영 필드라 백업에서 가져오지 않는다(M3-12). */
function restorableFields(backup: EditorFields, current: EditorFields, mode: EditorMode) {
  if (mode !== 'revision') return backup;
  return { ...backup, slug: current.slug, isFeatured: current.isFeatured };
}

/**
 * 편집 세션(마운트·postId 하나)이 끝났는지 알려 준다(판정 12). 비동기 흐름은 시작할 때 begin()으로 표를 받고,
 * 응답을 받은 뒤 그 표가 끝났으면 타이머·후속 저장·상태 갱신·알림·이동을 하지 않는다.
 */
/** 화면은 그대로 두고 주소만 편집 주소로 바꾼다. */
function replaceAddressOnly(createdId: number) {
  // 첫 인자를 null로 둔다: Next의 내부 표식(__NA)이 든 state를 넘기면 Next가 경로 동기화를 건너뛴다.
  window.history.replaceState(null, '', `/admin/posts/${createdId}`);
}

function useEditSession(postId: number | 'new') {
  const sessionRef = useRef(0);
  useEffect(
    () => () => {
      sessionRef.current += 1;
    },
    [postId],
  );
  return useCallback(() => {
    const session = sessionRef.current;
    return () => sessionRef.current !== session;
  }, []);
}

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

export function usePostEditor(postId: number | 'new') {
  const router = useRouter();
  const [loadState, setLoadState] = useState<LoadState>(postId === 'new' ? 'ready' : 'loading');
  const [snapshot, setSnapshotState] = useState<ServerSnapshot>(NEW_POST_SNAPSHOT);
  const [fields, setFieldsState] = useState<EditorFields>(EMPTY_FIELDS);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockingPhase, setLockingPhase] = useState<LockingPhase | null>(null);
  const [stopped, setStopped] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [backupNotice, setBackupNotice] = useState<EditorFields | null>(null);
  // 즉시 반영·비공개 성공 안내(aria-live="polite", M3-12b2 규약 2·8).
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // 비동기 흐름(타이머·응답 처리)은 렌더 사이에 바뀐 최신 값을 봐야 하므로 ref에도 같이 둔다.
  const snapshotRef = useRef(snapshot);
  const fieldsRef = useRef(fields);
  const operationRef = useRef<Promise<unknown> | null>(null);
  const stoppedRef = useRef(false);
  // 마지막 실패 안내(새 글 발행 실패를 편집 화면으로 넘길 때 쓴다, 판정 15).
  const lastFailureRef = useRef<PublishFailureNotice | null>(null);
  // 새 글 화면에서 넘겨받은 발행 실패 안내. 마운트할 때 한 번만 꺼낸다.
  const [handedOver] = useState(() => (postId === 'new' ? undefined : takePublishFailure(postId)));
  const lockedRef = useRef(false);
  const autosaveTimer = useRef<Timer>(undefined);
  const backupTimer = useRef<Timer>(undefined);
  const routerRef = useLatest(router);
  const beginSession = useEditSession(postId);
  const conflicts = useConflictState();
  const { pendingRef: conflictRef, show: showConflict, clear: clearConflict } = conflicts;

  const setSnapshot = useCallback((next: ServerSnapshot) => {
    snapshotRef.current = next;
    setSnapshotState(next);
  }, []);

  const setFields = useCallback((next: EditorFields) => {
    fieldsRef.current = next;
    setFieldsState(next);
  }, []);

  const isDirty = useCallback(() => !sameFields(fieldsRef.current, snapshotRef.current.saved), []);
  const isLocked = useCallback(() => lockedRef.current, []);

  // ───────────── 로컬 백업 (규약 6) ─────────────

  /**
   * 저장 충돌 때문에 자동저장이 멈춰 있는가(확인창이 열려 있거나 [나중에]로 미뤘거나, latest 없는 409·새 글 화면이 넘긴 409).
   * 이때 snapshot.saved는 "서버의 이전 저장본"일 뿐 내 편집이 서버에 반영됐다는 뜻이 아니다. 그래서 saved와 같아 보여도
   * 백업을 지우거나 이탈 경고를 거두면 풀리지 않은 내 편집을 잃는다(M3-12b1 Codex r2). 충돌이 풀리면 resumeAutosave가 false로 돌린다.
   */
  const isConflictStopped = useCallback(() => stoppedRef.current, []);

  const backupNow = useCallback(() => {
    const current = snapshotRef.current;
    const id = backupIdOf(current);
    if (!isConflictStopped() && sameFields(fieldsRef.current, current.saved)) clearBackup(id);
    else writeBackup(id, fieldsRef.current, new Date().toISOString());
  }, [isConflictStopped]);

  /**
   * 충돌이 나면 debounce를 기다리지 않고 지금 편집 내용을 백업한다(M3-12b1 규약 2). 서버의 이전 저장본과 같아도 쓴다:
   * 서버 버전을 불러온 뒤 복원 안내로 되살릴 "내 버전"이기 때문이다.
   */
  const backupMineNow = useCallback(() => {
    clearTimeout(backupTimer.current);
    backupTimer.current = undefined;
    writeBackup(backupIdOf(snapshotRef.current), fieldsRef.current, new Date().toISOString());
  }, []);

  const scheduleBackup = useCallback(() => {
    clearTimeout(backupTimer.current);
    backupTimer.current = setTimeout(() => {
      backupTimer.current = undefined;
      backupNow();
    }, BACKUP_DEBOUNCE_MS);
  }, [backupNow]);

  /** 기다리던 백업을 지금 쓴다(편집을 서버 상태로 바꾸기 전에 마지막 입력을 남긴다). */
  const flushBackup = useCallback(() => {
    clearTimeout(backupTimer.current);
    backupTimer.current = undefined;
    backupNow();
  }, [backupNow]);

  /** 서버에 저장된 내용과 같은 백업은 지운다(다시 열 때 복원 안내가 뜨지 않게). */
  const dropBackupIfSaved = useCallback(
    (id: BackupId, saved: EditorFields[]) => {
      // 충돌로 멈춘 동안의 백업은 서버에 반영되지 않은 내 편집이라 지우지 않는다.
      if (isConflictStopped()) return;
      const raw = readBackupFields(id);
      if (raw === undefined) return;
      const backup = coerceFields(raw, EMPTY_FIELDS);
      if (saved.some((fieldsSaved) => sameFields(backup, fieldsSaved))) clearBackup(id);
    },
    [isConflictStopped],
  );

  // ───────────── 서버 요청 직렬화 ─────────────

  /** 서버 요청을 하나씩만 보낸다. 다른 요청이 진행 중이면 undefined를 돌려주고 보내지 않는다. */
  const runExclusive = useCallback(
    async <T>(work: () => Promise<T>, onSaving = false): Promise<T | undefined> => {
      if (operationRef.current) return undefined;
      const ended = beginSession();
      const running = work();
      operationRef.current = running;
      setBusy(true);
      if (onSaving) setSaving(true);
      try {
        return await running;
      } finally {
        operationRef.current = null;
        if (!ended()) {
          setBusy(false);
          if (onSaving) setSaving(false);
        }
      }
    },
    [beginSession],
  );

  /** 진행 중인 서버 요청이 있으면 끝나기를 기다린다(성공·실패 상관없이). */
  const waitForOperation = useCallback(async () => {
    if (operationRef.current) await operationRef.current.catch(() => undefined);
  }, []);

  /** 예약된 자동저장을 취소한다. */
  const cancelAutosave = useCallback(() => {
    clearTimeout(autosaveTimer.current);
    autosaveTimer.current = undefined;
  }, []);

  /** 충돌(409) 뒤 자동저장을 멈춘다. 충돌을 풀기 전에는 자동·수동 저장 모두 보내지 않는다. */
  const stopAutosave = useCallback(() => {
    stoppedRef.current = true;
    setStopped(true);
    cancelAutosave();
  }, [cancelAutosave]);

  const resumeAutosave = useCallback(() => {
    stoppedRef.current = false;
    setStopped(false);
  }, []);

  /** 충돌 확인창을 연다(M3-12b1 규약 2·9). 저장 충돌이면 자동저장을 멈추고 내 편집을 바로 백업한다. */
  const openConflict = useCallback(
    (conflict: PendingConflict) => {
      // 강제 발행 확인창(공개본 기준 버전 어긋남)은 작업본 저장과 상관없어 자동저장을 멈추지 않는다(규약 9).
      if (conflict.code !== FORCE_PUBLISH_CODE) {
        stopAutosave();
        backupMineNow();
      }
      setAlertMessage(null);
      showConflict(conflict);
    },
    [backupMineNow, showConflict, stopAutosave],
  );

  /**
   * 실패를 알린다. 확인창으로 다룰 충돌이면 확인창을 열고, 그 밖의 409(latest 없음 등)는 자동저장을 멈추고 문구로 알린다.
   * 로그인 페이지로 이동 중(401)이면 알리지 않는다.
   */
  const reportFailure = useCallback(
    (error: unknown, origin: ConflictOrigin) => {
      if (isSignedOutFailure(error)) return;
      const message = failureMessage(error);
      lastFailureRef.current = { message, stopped: isConflictFailure(error) };
      const conflict = conflictFrom(error, origin);
      if (conflict) {
        openConflict(conflict);
        return;
      }
      if (isConflictFailure(error)) stopAutosave();
      setAlertMessage(message);
    },
    [openConflict, stopAutosave],
  );

  // ───────────── 저장 (규약 4·5) ─────────────

  const scheduleAutosaveRef = useRef<() => void>(() => {});

  const applySaved = useCallback(
    (detail: AdminPostDetail, sent: EditorFields) => {
      const next = snapshotOf(detail);
      setSnapshot(next);
      setFields(mergeServerValues(fieldsRef.current, sent, next.saved));
      setLastSavedAt(new Date());
      setSaveFailed(false);
      setAlertMessage(null);
      return next;
    },
    [setFields, setSnapshot],
  );

  /**
   * 즉시 반영 응답(또는 그 충돌의 latest)의 공개본으로 스냅샷과 slug·Featured 화면 값만 맞춘다(M3-12b2 규약 2·3).
   * 작업본 스냅샷·편집 중인 다른 필드는 그대로 둔다. slug·Featured는 저장된 값(saved)도 함께 바꿔 "저장되지 않은 변경"이 되지 않게 한다.
   * 편집 내용의 기준 version은 contentBaseAfter 규칙으로만 바꾼다(충돌이면 그대로, Codex r2).
   */
  const applyServerPost = useCallback(
    (result: InstantPostResult) => {
      const current = snapshotRef.current;
      const { post } = result;
      const instant = { slug: post.slug, isFeatured: post.isFeatured };
      setSnapshot({
        ...current,
        post,
        contentBaseVersion: contentBaseAfter(current.contentBaseVersion, result),
        saved: { ...current.saved, ...instant },
      });
      setFields({ ...fieldsRef.current, ...instant });
    },
    [setFields, setSnapshot],
  );

  /**
   * 새 글이 만들어졌다. 백업을 새 id로 옮기고, 화면 주소를 편집 주소로 바꾼다(발행 흐름은 발행 뒤에 바꾼다).
   * 주소만 바꾸고 화면은 다시 그리지 않는다: router.replace는 라우트가 달라 에디터를 새로 마운트하므로,
   * 진행 중인 이미지 업로드·열린 선택 창의 결과가 버려진다(M3-12a Codex r7). Next App Router는 네이티브
   * history.replaceState를 감지해 usePathname 등을 새 주소에 맞춘다. 새로고침하면 생성된 글의 편집 화면이 뜬다.
   */
  const handleCreated = useCallback((createdId: number, navigateNow: boolean) => {
    moveBackup('new', createdId);
    if (navigateNow) replaceAddressOnly(createdId);
  }, []);

  const sendSave = useCallback(
    async (trigger: SaveTrigger): Promise<boolean> => {
      const before = snapshotRef.current;
      const sent = fieldsRef.current;
      const request = buildSaveRequest({
        mode: before.mode,
        postId: before.postId ?? undefined,
        fields: sent,
        changed: changedFieldNames(sent, before.saved),
        postVersion: saveBaseVersionOf(before),
        draft: before.draft
          ? { draftId: before.draft.draftId, version: before.draft.version }
          : null,
      });
      const ended = beginSession();
      try {
        const detail = await sendSaveRequest(request, before.postId);
        if (ended()) return false;
        const after = applySaved(detail, sent);
        if (before.mode === 'new') handleCreated(detail.post.id, trigger !== 'publish');
        dropBackupIfSaved(backupIdOf(after), [sent, after.saved]);
        return true;
      } catch (error) {
        if (ended()) return false;
        setSaveFailed(true);
        reportFailure(error, 'save');
        return false;
      }
    },
    [applySaved, beginSession, dropBackupIfSaved, handleCreated, reportFailure],
  );

  /** 지금 내용을 서버에 저장한다. 저장할 것이 없으면 true, 저장하지 못했으면 false. */
  const save = useCallback(
    async (trigger: SaveTrigger): Promise<boolean> => {
      // 저장을 시작하면 예약된 자동저장은 취소한다(판정 9). 성공 뒤 남은 변경이 있으면 다시 예약하고,
      // 실패하면 예약하지 않아 새 변경이 생길 때만 다시 30초를 센다.
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = undefined;
      if (stoppedRef.current) return false;
      if (!isDirty()) return true;
      const titleMissing = fieldsRef.current.title.trim() === '';
      if (snapshotRef.current.mode === 'new' && titleMissing) return false;

      const ended = beginSession();
      const saved = await runExclusive(() => sendSave(trigger), true);
      if (saved === undefined || ended()) return false;
      // 응답을 받으면 타이머를 모두 정리하고 결과로만 정한다(판정 11). 요청 중에 들어온 입력은 남은 변경일 뿐이라
      // 실패 뒤 재시도 근거가 되지 않고, 성공 뒤에는 응답 시점부터 다시 30초를 센다.
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = undefined;
      // 저장하는 동안 들어온 변경은 다시 30초 뒤 저장한다. 실패했으면 다음 변경 때 다시 시도한다.
      if (saved && isDirty()) scheduleAutosaveRef.current();
      return saved;
    },
    [beginSession, isDirty, runExclusive, sendSave],
  );

  const scheduleAutosave = useCallback(() => {
    if (autosaveTimer.current !== undefined || stoppedRef.current) return;
    // 서버 요청이 진행 중이면 예약하지 않는다(판정 11). 그 변경은 응답 뒤 결과에 따라 처리한다.
    if (operationRef.current) return;
    autosaveTimer.current = setTimeout(() => {
      autosaveTimer.current = undefined;
      void save('auto');
    }, AUTOSAVE_DELAY_MS);
  }, [save]);

  useEffect(() => {
    scheduleAutosaveRef.current = scheduleAutosave;
  }, [scheduleAutosave]);

  /** 즉시 반영 요청이 끝났다: 요청 중에는 자동저장을 예약하지 않으므로, 그동안 들어온 편집이 있으면 지금 예약한다. */
  const resumeAfterRequest = useCallback(() => {
    if (isDirty()) scheduleAutosaveRef.current();
  }, [isDirty]);

  /** 사용자가 필드를 바꿨다: 화면 값을 바꾸고 자동저장·로컬 백업을 예약한다. */
  const editFields = useCallback(
    (patch: Partial<EditorFields>) => {
      // 발행·폐기 중에는 입력을 받지 않는다(화면도 잠겨 있다). 응답으로 다시 시작할 때 사라지기 때문이다.
      if (lockedRef.current) return;
      setFields({ ...fieldsRef.current, ...patch });
      scheduleAutosave();
      scheduleBackup();
    },
    [scheduleAutosave, scheduleBackup, setFields],
  );

  // ───────────── 발행·작업본 (규약 9) ─────────────

  /** 다른 요청이 끝나기를 기다린 뒤 남은 변경을 저장한다. 발행(합치는 비공개 포함) 전에 부른다. */
  const saveBeforePublish = useCallback(
    async (ended: () => boolean): Promise<boolean> => {
      await waitForOperation();
      if (ended()) return false;
      if (snapshotRef.current.mode === 'new' && fieldsRef.current.title.trim() === '') {
        setAlertMessage(TITLE_REQUIRED_FOR_PUBLISH);
        return false;
      }
      return save('publish');
    },
    [save, waitForOperation],
  );

  /** 처음 연 값과 다른 백업이 있으면 복원 안내를 띄운다. */
  const offerBackup = useCallback((id: BackupId, initial: EditorFields, mode: EditorMode) => {
    const raw = readBackupFields(id);
    if (raw === undefined) return;
    const backup = restorableFields(coerceFields(raw, initial), initial, mode);
    if (!sameFields(backup, initial)) setBackupNotice(backup);
  }, []);

  /**
   * 서버 상태로 편집을 다시 시작한다(발행·수정사항 발행·작업본 폐기·비공개 뒤, 충돌의 [서버 버전 불러오기]).
   * 작업본 폐기는 입력을 버리는 것이 의도라 백업을 항상 지운다(판정 10). 그 밖에는 서버 내용과 같은 백업만 지우고,
   * 다른 백업은 남겨 복원 안내를 다시 띄운다(판정 8, M3-12b1 규약 5).
   */
  const restartFrom = useCallback(
    (detail: AdminPostDetail, backup: BackupOnRestart) => {
      const next = snapshotOf(detail);
      const id = backupIdOf(next);
      setSnapshot(next);
      setFields(next.saved);
      setAlertMessage(null);
      setNoticeMessage(null);
      setSaveFailed(false);
      clearTimeout(backupTimer.current);
      backupTimer.current = undefined;
      // 서버의 지금 상태로 다시 시작했으니 남아 있던 충돌은 풀린 것이다([서버 버전 불러오기], [나중에] 뒤 폐기 성공 등).
      if (conflictRef.current) {
        clearConflict();
        resumeAutosave();
      }
      if (backup === 'drop') {
        clearBackup(id);
        setBackupNotice(null);
        return;
      }
      dropBackupIfSaved(id, [next.saved]);
      offerBackup(id, next.saved, next.mode);
    },
    [
      clearConflict,
      conflictRef,
      dropBackupIfSaved,
      offerBackup,
      resumeAutosave,
      setFields,
      setSnapshot,
    ],
  );

  /** 발행·폐기 흐름 전체(앞선 저장 포함) 동안 편집을 잠그고, 성공·실패와 상관없이 푼다(판정 8). */
  // flow는 세션 표(ended)를 받아, await 뒤 다음 요청을 시작하기 전에 세션이 끝났는지 확인한다.
  // 세션 표는 흐름을 시작할 때 한 번만 받는다(끝난 뒤에 받으면 새 세션으로 보이기 때문이다).
  const withLock = useCallback(
    async (phase: LockingPhase, flow: (ended: () => boolean) => Promise<void>) => {
      if (lockedRef.current) return;
      const ended = beginSession();
      lockedRef.current = true;
      setLockingPhase(phase);
      try {
        await flow(ended);
      } finally {
        lockedRef.current = false;
        if (!ended()) setLockingPhase(null);
      }
    },
    [beginSession],
  );

  /** 발행·폐기·비공개 요청 하나를 보내고 응답으로 다시 시작한다. 실패하면 알린다(충돌이면 origin에 맞는 확인창). */
  const runPostAction = useCallback(
    async (
      phase: LockingPhase,
      action: (current: ServerSnapshot) => Promise<AdminPostDetail>,
      options: PostActionOptions = {},
    ) => {
      const origin = options.origin ?? DEFAULT_ORIGINS[phase];
      const backup = options.backup ?? (phase === 'discarding' ? 'drop' : 'offer');
      const ended = beginSession();
      const detail = await runExclusive(async () => {
        try {
          return await action(snapshotRef.current);
        } catch (error) {
          if (!ended()) reportFailure(error, origin);
          return undefined;
        }
      });
      if (!detail || ended()) return undefined;
      restartFrom(detail, backup);
      return detail;
    },
    [beginSession, reportFailure, restartFrom, runExclusive],
  );

  const publish = useCallback(
    (publishedAt?: string) =>
      withLock('publishing', async (ended) => {
        const createdHere = snapshotRef.current.mode === 'new';
        if (!(await saveBeforePublish(ended)) || ended()) return;
        lastFailureRef.current = null;
        const published = await runPostAction('publishing', ({ post }) =>
          publishPost(post!.id, {
            expectedVersion: post!.version,
            ...(publishedAt ? { publishedAt } : {}),
          }),
        );
        const createdId = snapshotRef.current.postId;
        if (!createdHere || createdId === null || ended()) return;
        // 새 글은 발행까지 끝낸 뒤 편집 주소로 바꾼다(먼저 바꾸면 화면이 다시 열리며 발행 결과를 놓친다).
        // 발행이 실패해도 글은 생겼으므로 옮겨 가고, 실패 안내는 편집 화면에 넘긴다(판정 15).
        // 단, 충돌 확인창이 열렸다면 화면을 다시 마운트하지 않고 주소만 바꾼다: 다시 마운트하면 확인창·내 편집·
        // 충돌 상태가 사라진다(M3-12b1 Codex r3, M3-12a Codex r7·r8과 같은 이유). 안내 인계도 하지 않는다.
        if (!published && conflictRef.current) {
          replaceAddressOnly(createdId);
          return;
        }
        if (!published && lastFailureRef.current) {
          leavePublishFailure(createdId, lastFailureRef.current);
        }
        routerRef.current.replace(`/admin/posts/${createdId}`);
      }),
    [conflictRef, routerRef, runPostAction, saveBeforePublish, withLock],
  );

  const publishRevision = useCallback(
    () =>
      withLock('publishing', async (ended) => {
        if (!(await saveBeforePublish(ended)) || ended()) return;
        if (!snapshotRef.current.draft) return;
        await runPostAction('publishing', ({ post, draft }) =>
          publishDraft(post!.id, { draftId: draft!.draftId, expectedVersion: draft!.version }),
        );
      }),
    [runPostAction, saveBeforePublish, withLock],
  );

  const discardRevision = useCallback(
    () =>
      withLock('discarding', async (ended) => {
        await waitForOperation();
        if (ended() || !snapshotRef.current.draft) return;
        cancelAutosave();
        await runPostAction('discarding', ({ post, draft }) =>
          discardDraft(post!.id, { draftId: draft!.draftId, version: draft!.version }),
        );
      }),
    [cancelAutosave, runPostAction, waitForOperation, withLock],
  );

  // ───────────── 충돌 처리 (M3-12b1 규약 5·6·9) ─────────────
  // 확인창에서 사용자가 고른 동작만 요청을 보낸다. 충돌 뒤 자동으로 다시 보내지 않는다.

  /** [서버 버전 불러오기]: 409의 서버 상태로 다시 시작한다. 충돌 때 쓴 백업은 남아 복원 안내로 되살릴 수 있다(규약 5). */
  const loadServerVersion = useCallback(() => {
    const pending = conflictRef.current;
    if (!pending) return;
    // [나중에] 뒤 2초 안에 더한 편집은 아직 백업 전일 수 있다. 화면을 서버 내용으로 바꾸면 사라지므로 바꾸기 전에 지금 값을
    // 먼저 쓴다(대기 중인 debounce 백업도 이것이 대신한다). 서버 내용과 같으면 restartFrom이 그 백업을 지운다.
    backupMineNow();
    restartFrom(pending.latest, 'offer');
  }, [backupMineNow, conflictRef, restartFrom]);

  /**
   * [내 버전 적용](확인 뒤): 서버 상태를 저장 기준으로 삼고 화면의 내 값은 그대로 둔 채 수동 저장과 같은 경로로 바로 저장한다(규약 6).
   * 보내는 버전·draftId가 latest를 따르므로 서버의 변경이 내 버전으로 바뀐다. 또 409면 새 latest로 확인창이 다시 열린다.
   */
  const applyMyVersion = useCallback(async () => {
    const pending = conflictRef.current;
    if (!pending?.allowApplyMine) return;
    clearConflict();
    resumeAutosave();
    setSnapshot(snapshotOf(pending.latest));
    await save('manual');
  }, [clearConflict, conflictRef, resumeAutosave, save, setSnapshot]);

  /**
   * [그래도 발행]: 확인창에 보인 공개본 version을 confirmedPostVersion으로 보내 강제 발행한다(규약 9).
   * 그사이 공개본이 또 바뀌었으면 서버가 다시 DRAFT_BASE_OUTDATED를 주고, 확인창이 새 내용·재확인 문구로 다시 열린다.
   */
  const forcePublish = useCallback(
    () =>
      withLock('publishing', async (ended) => {
        const pending = conflictRef.current;
        if (pending?.code !== FORCE_PUBLISH_CODE || pending.action !== 'publish') return;
        clearConflict();
        if (!(await saveBeforePublish(ended)) || ended()) return;
        if (!snapshotRef.current.draft) return;
        const confirmedPostVersion = pending.latest.post.version;
        await runPostAction(
          'publishing',
          ({ post, draft }) =>
            publishDraft(post!.id, {
              draftId: draft!.draftId,
              expectedVersion: draft!.version,
              force: true,
              confirmedPostVersion,
            }),
          { origin: 'forcePublish' },
        );
      }),
    [clearConflict, conflictRef, runPostAction, saveBeforePublish, withLock],
  );

  // ───────────── 즉시 반영 필드·비공개 전환 (M3-12b2) ─────────────

  const instantFields = useInstantFields({
    snapshotRef,
    beginSession,
    runExclusive,
    waitForOperation,
    isLocked,
    applyServerPost,
    setAlertMessage,
    stopAutosave,
    resumeAfterRequest,
    notify: setNoticeMessage,
  });

  const { unpublish, forceUnpublish } = useUnpublish({
    withLock,
    saveBeforePublish,
    runPostAction,
    waitForOperation,
    cancelAutosave,
    flushBackup,
    conflictRef,
    clearConflict,
    notify: setNoticeMessage,
  });

  // ───────────── 백업 복원 안내 (규약 6) ─────────────

  const restoreBackup = useCallback(() => {
    if (!backupNotice) return;
    setBackupNotice(null);
    editFields(restorableFields(backupNotice, fieldsRef.current, snapshotRef.current.mode));
  }, [backupNotice, editFields]);

  const discardBackup = useCallback(() => {
    setBackupNotice(null);
    clearBackup(backupIdOf(snapshotRef.current));
  }, []);

  /** 새 글 화면이 넘긴 발행 실패 안내를 보이고, 409였으면 자동저장을 멈춘 채 시작한다(판정 15). */
  const applyHandedOver = useCallback((notice: PublishFailureNotice) => {
    setAlertMessage(notice.message);
    if (!notice.stopped) return;
    stoppedRef.current = true;
    setStopped(true);
  }, []);

  // ───────────── 불러오기 (규약 3) ─────────────

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (postId === 'new') {
        offerBackup('new', EMPTY_FIELDS, 'new');
        return;
      }
      try {
        const detail = await fetchPostDetail(postId);
        if (cancelled) return;
        const next = snapshotOf(detail);
        setSnapshot(next);
        setFields(next.saved);
        setLoadState('ready');
        offerBackup(postId, next.saved, next.mode);
        if (handedOver) applyHandedOver(handedOver);
      } catch (error) {
        if (cancelled || isSignedOutFailure(error)) return;
        const missing = (error as { status?: number }).status === HTTP_NOT_FOUND;
        setLoadState(missing ? 'missing' : 'failed');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [applyHandedOver, handedOver, offerBackup, postId, setFields, setSnapshot]);

  // 화면을 떠나면 예약한 저장을 멈춘다. 기다리던 백업은 바로 한 번 써서 마지막 입력을 남긴다.
  useEffect(
    () => () => {
      clearTimeout(autosaveTimer.current);
      if (backupTimer.current === undefined) return;
      clearTimeout(backupTimer.current);
      backupNow();
    },
    [backupNow],
  );

  // ───────────── 이탈 경고 (규약 7) ─────────────

  useEffect(() => {
    function warnUnsaved(event: BeforeUnloadEvent) {
      if (!isDirty() && !operationRef.current && !isConflictStopped()) return;
      event.preventDefault();
    }
    window.addEventListener('beforeunload', warnUnsaved);
    return () => window.removeEventListener('beforeunload', warnUnsaved);
  }, [isConflictStopped, isDirty]);

  const dirty = !sameFields(fields, snapshot.saved);
  const conflict = useMemo(
    () => conflictViewOf(conflicts.pending, fields, snapshot.mode),
    [conflicts.pending, fields, snapshot.mode],
  );

  return {
    loadState,
    snapshot,
    fields,
    dirty,
    saving,
    busy,
    lockingPhase,
    stopped,
    saveFailed,
    alertMessage,
    lastSavedAt,
    backupNotice,
    noticeMessage,
    editFields,
    save,
    publish,
    publishRevision,
    discardRevision,
    restoreBackup,
    discardBackup,
    conflict,
    conflictOpen: conflicts.isOpen,
    loadServerVersion,
    applyMyVersion,
    postponeConflict: conflicts.postpone,
    reopenConflict: conflicts.reopen,
    forcePublish,
    cancelForcePublish: conflicts.cancelForcePublish,
    ...instantFields,
    unpublish,
    forceUnpublish,
  };
}

export type PostEditorState = ReturnType<typeof usePostEditor>;
