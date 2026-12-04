'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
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

// 에디터의 서버 저장·자동저장·로컬 백업·발행 흐름 (지시서 M3-11 규약 3~9, 프론트 §7.3).
// 화면(PostEditor)은 이 훅이 돌려주는 상태와 동작만 쓴다.
//
// 저장 규칙 요약
// - 서버에 저장되지 않은 변경이 생기면 그때부터 30초 뒤 저장한다(입력이 계속돼도 미루지 않는다).
// - 서버 요청(저장·발행·폐기)은 한 번에 하나만 보낸다. 진행 중에 들어온 저장 요청은 버리고, 끝난 뒤 남은 변경이 있으면 다시 30초를 센다.
// - 409는 다른 곳에서 글이 바뀐 것이므로 자동저장을 멈춘다(재시도·덮어쓰기 없음, 충돌 다이얼로그는 M3-12).
//   그 밖의 실패는 알리고, 다음 변경 때 다시 시도한다.

export const AUTOSAVE_DELAY_MS = 30_000;
export const BACKUP_DEBOUNCE_MS = 2_000;

/** 서버가 알고 있는 글 상태. saved는 그 내용을 편집 필드 모양으로 바꾼 값(변경 비교·백업 비교 기준)이다. */
export interface ServerSnapshot {
  mode: EditorMode;
  postId: number | null;
  post: AdminPost | null;
  draft: PostDraft | null;
  saved: EditorFields;
}

export type LoadState = 'loading' | 'ready' | 'missing' | 'failed';
/** 편집을 잠그는 서버 작업(판정 8). 응답으로 편집을 다시 시작하므로 그동안의 입력은 받지 않는다. */
export type LockingPhase = 'publishing' | 'discarding';
type SaveTrigger = 'auto' | 'manual' | 'publish';
type Timer = ReturnType<typeof setTimeout> | undefined;

const NEW_POST_SNAPSHOT: ServerSnapshot = {
  mode: 'new',
  postId: null,
  post: null,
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
    draft: detail.draft,
    saved: fieldsFromDetail(detail),
  };
}

const backupIdOf = (snapshot: ServerSnapshot): BackupId => snapshot.postId ?? 'new';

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

  const setSnapshot = useCallback((next: ServerSnapshot) => {
    snapshotRef.current = next;
    setSnapshotState(next);
  }, []);

  const setFields = useCallback((next: EditorFields) => {
    fieldsRef.current = next;
    setFieldsState(next);
  }, []);

  const isDirty = useCallback(() => !sameFields(fieldsRef.current, snapshotRef.current.saved), []);

  // ───────────── 로컬 백업 (규약 6) ─────────────

  const backupNow = useCallback(() => {
    const current = snapshotRef.current;
    const id = backupIdOf(current);
    if (sameFields(fieldsRef.current, current.saved)) clearBackup(id);
    else writeBackup(id, fieldsRef.current, new Date().toISOString());
  }, []);

  const scheduleBackup = useCallback(() => {
    clearTimeout(backupTimer.current);
    backupTimer.current = setTimeout(() => {
      backupTimer.current = undefined;
      backupNow();
    }, BACKUP_DEBOUNCE_MS);
  }, [backupNow]);

  /** 서버에 저장된 내용과 같은 백업은 지운다(다시 열 때 복원 안내가 뜨지 않게). */
  const dropBackupIfSaved = useCallback((id: BackupId, saved: EditorFields[]) => {
    const raw = readBackupFields(id);
    if (raw === undefined) return;
    const backup = coerceFields(raw, EMPTY_FIELDS);
    if (saved.some((fieldsSaved) => sameFields(backup, fieldsSaved))) clearBackup(id);
  }, []);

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

  const stopOnConflict = useCallback((error: unknown) => {
    if (!isConflictFailure(error)) return;
    stoppedRef.current = true;
    setStopped(true);
    clearTimeout(autosaveTimer.current);
    autosaveTimer.current = undefined;
  }, []);

  /** 실패를 알린다. 로그인 페이지로 이동 중(401)이면 알리지 않는다. */
  const reportFailure = useCallback(
    (error: unknown) => {
      stopOnConflict(error);
      if (isSignedOutFailure(error)) return;
      const message = failureMessage(error);
      lastFailureRef.current = { message, stopped: isConflictFailure(error) };
      setAlertMessage(message);
    },
    [stopOnConflict],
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

  // 본문 이미지 업로드 중에 새 글이 처음 저장되면 주소 이동을 미룬다. 이동하면 에디터가 새로 마운트되어
  // 진행 중인 업로드의 결과(치환·제거)가 버려지기 때문이다(M3-12a Codex r6). 업로드가 끝나고 본문이 저장되면 이동한다.
  const uploadsPendingRef = useRef(false);
  const deferredNavigationId = useRef<number | null>(null);
  const disposedRef = useRef(false);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      deferredNavigationId.current = null;
    };
  }, []);

  /** 미뤄 둔 이동을 할 수 있으면(업로드가 끝났고 저장할 변경이 없으면) 이동한다. */
  const navigateIfSettled = useCallback(() => {
    const createdId = deferredNavigationId.current;
    if (createdId === null || uploadsPendingRef.current || disposedRef.current) return;
    if (!sameFields(fieldsRef.current, snapshotRef.current.saved)) return;
    deferredNavigationId.current = null;
    routerRef.current.replace(`/admin/posts/${createdId}`);
  }, [routerRef]);

  /** 새 글이 만들어졌다. 백업을 새 id로 옮기고, 화면 주소를 편집 주소로 바꾼다(발행 흐름은 발행 뒤에 바꾼다). */
  const handleCreated = useCallback(
    (createdId: number, navigateNow: boolean) => {
      moveBackup('new', createdId);
      if (!navigateNow) return;
      if (uploadsPendingRef.current) deferredNavigationId.current = createdId;
      else routerRef.current.replace(`/admin/posts/${createdId}`);
    },
    [routerRef],
  );

  const sendSave = useCallback(
    async (trigger: SaveTrigger): Promise<boolean> => {
      const before = snapshotRef.current;
      const sent = fieldsRef.current;
      const request = buildSaveRequest({
        mode: before.mode,
        postId: before.postId ?? undefined,
        fields: sent,
        changed: changedFieldNames(sent, before.saved),
        postVersion: before.post?.version,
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
        navigateIfSettled();
        return true;
      } catch (error) {
        if (ended()) return false;
        setSaveFailed(true);
        reportFailure(error);
        return false;
      }
    },
    [applySaved, beginSession, dropBackupIfSaved, handleCreated, navigateIfSettled, reportFailure],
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

  /**
   * 본문 이미지 업로드가 진행 중인지 알린다. 끝나면(성공·실패 무관) 미뤄 둔 주소 이동을 한다.
   * 치환·제거로 본문이 바뀌었으면 먼저 저장하고(저장 성공 뒤 이동), 저장할 것이 없으면 바로 이동한다.
   */
  const noteUploadsPending = useCallback(
    (pending: boolean) => {
      uploadsPendingRef.current = pending;
      if (pending || deferredNavigationId.current === null) return;
      if (sameFields(fieldsRef.current, snapshotRef.current.saved)) navigateIfSettled();
      else void save('manual');
    },
    [navigateIfSettled, save],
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

  /** 다른 요청이 끝나기를 기다린 뒤 남은 변경을 저장한다. 발행 전에 부른다. */
  const saveBeforePublish = useCallback(
    async (ended: () => boolean): Promise<boolean> => {
      if (operationRef.current) await operationRef.current.catch(() => undefined);
      if (ended()) return false;
      if (snapshotRef.current.mode === 'new' && fieldsRef.current.title.trim() === '') {
        setAlertMessage(TITLE_REQUIRED_FOR_PUBLISH);
        return false;
      }
      return save('publish');
    },
    [save],
  );

  /** 처음 연 값과 다른 백업이 있으면 복원 안내를 띄운다. */
  const offerBackup = useCallback((id: BackupId, initial: EditorFields, mode: EditorMode) => {
    const raw = readBackupFields(id);
    if (raw === undefined) return;
    const backup = restorableFields(coerceFields(raw, initial), initial, mode);
    if (!sameFields(backup, initial)) setBackupNotice(backup);
  }, []);

  /**
   * 서버 응답으로 편집을 다시 시작한다(발행·수정사항 발행·작업본 폐기 뒤).
   * 작업본 폐기는 입력을 버리는 것이 의도라 백업을 항상 지운다(판정 10). 발행은 응답과 같은 백업만 지우고,
   * 다른 백업은 남겨 복원 안내를 다시 띄운다(판정 8).
   */
  const restartFrom = useCallback(
    (detail: AdminPostDetail, phase: LockingPhase) => {
      const next = snapshotOf(detail);
      const id = backupIdOf(next);
      setSnapshot(next);
      setFields(next.saved);
      setAlertMessage(null);
      setSaveFailed(false);
      clearTimeout(backupTimer.current);
      backupTimer.current = undefined;
      if (phase === 'discarding') {
        clearBackup(id);
        setBackupNotice(null);
        return;
      }
      dropBackupIfSaved(id, [next.saved]);
      offerBackup(id, next.saved, next.mode);
    },
    [dropBackupIfSaved, offerBackup, setFields, setSnapshot],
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

  const runPostAction = useCallback(
    async (phase: LockingPhase, action: (current: ServerSnapshot) => Promise<AdminPostDetail>) => {
      const ended = beginSession();
      const detail = await runExclusive(async () => {
        try {
          return await action(snapshotRef.current);
        } catch (error) {
          if (!ended()) reportFailure(error);
          return undefined;
        }
      });
      if (!detail || ended()) return undefined;
      restartFrom(detail, phase);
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
        if (!published && lastFailureRef.current) {
          leavePublishFailure(createdId, lastFailureRef.current);
        }
        routerRef.current.replace(`/admin/posts/${createdId}`);
      }),
    [routerRef, runPostAction, saveBeforePublish, withLock],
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
        if (operationRef.current) await operationRef.current.catch(() => undefined);
        if (ended() || !snapshotRef.current.draft) return;
        clearTimeout(autosaveTimer.current);
        autosaveTimer.current = undefined;
        await runPostAction('discarding', ({ post, draft }) =>
          discardDraft(post!.id, { draftId: draft!.draftId, version: draft!.version }),
        );
      }),
    [runPostAction, withLock],
  );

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
      if (!isDirty() && !operationRef.current) return;
      event.preventDefault();
    }
    window.addEventListener('beforeunload', warnUnsaved);
    return () => window.removeEventListener('beforeunload', warnUnsaved);
  }, [isDirty]);

  const dirty = !sameFields(fields, snapshot.saved);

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
    editFields,
    noteUploadsPending,
    save,
    publish,
    publishRevision,
    discardRevision,
    restoreBackup,
    discardBackup,
  };
}

export type PostEditorState = ReturnType<typeof usePostEditor>;
