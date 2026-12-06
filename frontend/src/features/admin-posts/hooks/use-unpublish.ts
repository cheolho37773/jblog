'use client';

import { useCallback, type RefObject } from 'react';
import type { AdminPostDetail } from '../lib/editor-fields';
import { PostApiError } from '../lib/post-api';
import {
  unpublishBodyOf,
  unpublishCheckingDraft,
  type UnpublishBody,
  type UnpublishChoice,
} from '../lib/unpublish-request';
import { FORCE_PUBLISH_CODE, type PendingConflict } from './use-conflict-resolution';
import type { LockingPhase, PostActionOptions, ServerSnapshot } from './use-post-editor';

// 에디터의 비공개 전환 (지시서 M3-12b2 규약 7·8, 프론트 §7.3 "비공개 전환").
// 작업본이 없으면 공개본 version만, 있으면 고른 처리(합침·버림)와 작업본 id·version을 함께 보낸다. 흐름 전체를 발행처럼 잠그고
// (withLock), 성공하면 응답(초안)으로 편집을 다시 시작한다(이후 저장은 초안 PATCH). 충돌은 M3-12b1 확인창으로, 합침의 공개본 기준
// 어긋남(DRAFT_BASE_OUTDATED)과 강제 합침 뒤 공개본만 또 바뀐 충돌은 비공개용 강제 확인창으로 다룬다.
// 사용자가 고르기 전에는 다시 보내지 않는다.

const UNPUBLISHED_NOTICE = '글을 비공개로 바꿨습니다.';
const VERSION_CONFLICT_CODE = 'VERSION_CONFLICT';

type Flow = (ended: () => boolean) => Promise<void>;
type PostAction = (current: ServerSnapshot) => Promise<AdminPostDetail>;

/** usePostEditor가 넘기는 에디터 내부 도구. 모두 렌더 사이에 같은 함수다. */
export interface UnpublishDeps {
  withLock(phase: LockingPhase, flow: Flow): Promise<void>;
  /** 다른 요청이 끝나기를 기다린 뒤 남은 편집을 작업본에 저장한다. 저장하지 못했으면(충돌 등) false. */
  saveBeforePublish(ended: () => boolean): Promise<boolean>;
  /** 요청 하나를 보내고 성공하면 응답으로 편집을 다시 시작한다. 실패는 알리고(충돌이면 확인창) undefined. */
  runPostAction(
    phase: LockingPhase,
    action: PostAction,
    options?: PostActionOptions,
  ): Promise<AdminPostDetail | undefined>;
  waitForOperation(): Promise<void>;
  cancelAutosave(): void;
  /** 기다리던 로컬 백업을 지금 쓴다. */
  flushBackup(): void;
  conflictRef: RefObject<PendingConflict | null>;
  clearConflict(): void;
  notify(message: string | null): void;
}

/**
 * 강제 비공개([그래도 비공개]) 요청의 VERSION_CONFLICT 중 공개본만 바뀐 것을 강제 확인창의 재확인으로 바꾼다
 * (지시서 M3-12b2 Codex r3 판정). 강제 요청은 expectedVersion·confirmedPostVersion에 확인창에 보인 공개본 version을 함께 싣는데,
 * 서버는 공개본 version을 작업본보다 먼저 검사한다(404 → POST_NOT_PUBLISHED → 공개본 version → 작업본). 그래서 확인창을 연 뒤
 * 공개본이 또 바뀌면 DRAFT_BASE_OUTDATED가 아니라 VERSION_CONFLICT가 온다. latest의 작업본이 보낸 작업본(draftId·version)과
 * 같으면 바뀐 것은 공개본뿐이라, 작업본 쪽 검사까지 갔다면 받았을 DRAFT_BASE_OUTDATED로 바꾼다 → 강제 확인창이 최신 공개본과
 * 재확인 문구로 다시 열리고, 다음 [그래도 비공개]는 그 공개본 version을 보낸다. 작업본까지 달라졌으면 undefined(원래 실패 그대로
 * M3-12b1 일반 충돌 확인창). 어느 쪽도 다시 보내지 않는다.
 * 수정사항 발행의 강제 요청은 expectedVersion이 작업본 version이고 서버가 작업본을 먼저 대조하므로 공개본 변경이 처음부터
 * DRAFT_BASE_OUTDATED로 온다 — 이 바꿈이 필요 없다.
 */
function reconfirmIfOnlyPostChanged(error: unknown, body: UnpublishBody): PostApiError | undefined {
  if (body.force !== true) return undefined;
  if (!(error instanceof PostApiError) || error.code !== VERSION_CONFLICT_CODE) return undefined;
  const { latest } = error;
  if (!latest?.draft) return undefined;
  const sameDraft =
    latest.draft.draftId === body.draftId && latest.draft.version === body.expectedDraftVersion;
  if (!sameDraft) return undefined;
  return new PostApiError(error.status, FORCE_PUBLISH_CODE, latest);
}

/** 비공개 요청을 보낸다. 강제 요청에서 공개본만 바뀐 충돌은 강제 확인창 재확인으로 바꿔 던진다. */
async function sendUnpublish(id: number, body: UnpublishBody): Promise<AdminPostDetail> {
  try {
    return await unpublishCheckingDraft(id, body);
  } catch (error) {
    throw reconfirmIfOnlyPostChanged(error, body) ?? error;
  }
}

/**
 * 비공개 요청의 충돌 출처와 다시 시작할 때의 백업 규칙(규약 8). 버림은 작업본 폐기와 같이 [내 버전 적용] 없이 백업을 지우고,
 * 합침·작업본 없음은 발행과 같이 응답과 같은 백업만 지운다(다른 백업은 복원 안내로 남긴다).
 */
function restartRulesOf(choice: UnpublishChoice | undefined, forced: boolean): PostActionOptions {
  if (choice === 'discard') return { origin: 'unpublishDiscard', backup: 'drop' };
  return { origin: forced ? 'forceUnpublish' : 'unpublish', backup: 'offer' };
}

export function useUnpublish(deps: UnpublishDeps) {
  const {
    withLock,
    saveBeforePublish,
    runPostAction,
    waitForOperation,
    cancelAutosave,
    flushBackup,
    conflictRef,
    clearConflict,
    notify,
  } = deps;

  /** 비공개 요청 하나를 보낸다. confirmedPostVersion이 있으면 강제 합침이다. 성공하면 다시 시작한 뒤 알린다. */
  const send = useCallback(
    async (choice: UnpublishChoice | undefined, confirmedPostVersion?: number) => {
      const detail = await runPostAction(
        'unpublishing',
        ({ post, draft }) =>
          sendUnpublish(
            post!.id,
            unpublishBodyOf({ postVersion: post!.version, draft, choice, confirmedPostVersion }),
          ),
        restartRulesOf(choice, confirmedPostVersion !== undefined),
      );
      if (detail) notify(UNPUBLISHED_NOTICE);
    },
    [notify, runPostAction],
  );

  /**
   * 요청 전 준비(규약 7). 합침은 남은 편집을 먼저 작업본에 저장한다(저장이 충돌하면 그 확인창으로 끝난다).
   * 버림·작업본 없음은 저장하지 않고 대기 중인 자동저장을 취소한다. 작업본이 없을 때는 응답으로 다시 시작하며 화면에서 사라질
   * 편집을 로컬 백업에 먼저 남긴다(복원 안내로 되살릴 수 있게). 계속해도 되면 true.
   */
  const prepare = useCallback(
    async (choice: UnpublishChoice | undefined, ended: () => boolean): Promise<boolean> => {
      if (choice === 'merge') return saveBeforePublish(ended);
      await waitForOperation();
      cancelAutosave();
      if (choice === undefined) flushBackup();
      return !ended();
    },
    [cancelAutosave, flushBackup, saveBeforePublish, waitForOperation],
  );

  /** [비공개로 전환]: 작업본이 있으면 choice(합침·버림)를 받는다. */
  const unpublish = useCallback(
    (choice?: UnpublishChoice) =>
      withLock('unpublishing', async (ended) => {
        notify(null);
        if (!(await prepare(choice, ended)) || ended()) return;
        await send(choice);
      }),
    [notify, prepare, send, withLock],
  );

  /**
   * 비공개용 강제 확인창의 [그래도 비공개]: 확인창에 보인 공개본 version으로 강제 합침을 보낸다(규약 8).
   * 그사이 공개본만 또 바뀌었으면(서버는 VERSION_CONFLICT) 확인창이 새 공개본·재확인 문구로 다시 열린다(reconfirmIfOnlyPostChanged).
   */
  const forceUnpublish = useCallback(
    () =>
      withLock('unpublishing', async (ended) => {
        const pending = conflictRef.current;
        if (pending?.code !== FORCE_PUBLISH_CODE || pending.action !== 'unpublish') return;
        clearConflict();
        if (!(await saveBeforePublish(ended)) || ended()) return;
        await send('merge', pending.latest.post.version);
      }),
    [clearConflict, conflictRef, saveBeforePublish, send, withLock],
  );

  return { unpublish, forceUnpublish };
}
