'use client';

import { useCallback, useRef, useState } from 'react';
import {
  fieldsFromDetail,
  fieldsFromPost,
  type AdminPostDetail,
  type EditorFields,
  type EditorMode,
} from '../lib/editor-fields';
import { PostApiError, type ConflictCode } from '../lib/post-api';

// 에디터 저장 충돌의 상태 (지시서 M3-12b1 규약 1~9, 프론트 §7.3 "충돌 처리").
// 충돌 409(+ latest)를 확인창으로 다룰 충돌로 바꾸고, 지금 어떤 충돌이 남아 있는지·확인창이 열려 있는지를 쥔다.
// 충돌을 푸는 동작(서버 버전 불러오기·내 버전 적용·강제 발행)은 저장 흐름을 쥔 usePostEditor가 이 상태를 바꿔 가며 한다.

/**
 * 충돌이 난 요청. 폐기·작업본을 버리는 비공개 중 충돌은 [내 버전 적용]을 막고(규약 8, M3-12b2 규약 8),
 * 강제 발행·강제 비공개 중 충돌은 재확인 문구를 띄운다(규약 9). 비공개(unpublish*)의 강제 확인창은 비공개 문구로 연다.
 */
export type ConflictOrigin =
  | 'save'
  | 'publish'
  | 'discard'
  | 'forcePublish'
  | 'unpublish'
  | 'unpublishDiscard'
  | 'forceUnpublish';

/** 강제 확인창(DRAFT_BASE_OUTDATED)에서 [그래도 …]가 다시 보낼 동작: 수정사항 발행 또는 작업본을 합치는 비공개. */
export type ForceAction = 'publish' | 'unpublish';

/** 아직 고르지 않은 충돌. latest는 409 본문의 서버 지금 상태로, 고른 동작의 기준이 된다. */
export interface PendingConflict {
  code: ConflictCode;
  latest: AdminPostDetail;
  allowApplyMine: boolean;
  retried: boolean;
  /** 강제 확인창이 다시 보낼 동작. 강제 확인창이 아닌 충돌에서는 쓰지 않는다. */
  action: ForceAction;
}

/** 화면에 보일 충돌(usePostEditor 반환값 `conflict`). server는 latest에서 만든 필드, mine은 지금 편집 필드다. */
export interface ConflictView {
  code: ConflictCode;
  server: EditorFields;
  mine: EditorFields;
  allowApplyMine: boolean;
  retried: boolean;
  action: ForceAction;
}

/** 수정사항 발행의 공개본 기준 버전이 어긋남: 충돌 확인창 대신 강제 발행 확인창을 연다(규약 9). */
export const FORCE_PUBLISH_CODE = 'DRAFT_BASE_OUTDATED' satisfies ConflictCode;

type DialogConflictCode = Exclude<ConflictCode, typeof FORCE_PUBLISH_CODE>;

const DIALOG_CODES: ReadonlySet<string> = new Set<DialogConflictCode>([
  'VERSION_CONFLICT',
  'DRAFT_REPLACED',
  'DRAFT_EXISTS',
  'POST_CHANGED',
]);

const isDialogCode = (code: string | undefined): code is DialogConflictCode =>
  code !== undefined && DIALOG_CODES.has(code);

/** 입력을 버리려던 요청: 내 버전을 다시 저장하는 [내 버전 적용]을 두지 않는다. */
const DISCARDING_ORIGINS: ReadonlySet<ConflictOrigin> = new Set(['discard', 'unpublishDiscard']);
const FORCED_ORIGINS: ReadonlySet<ConflictOrigin> = new Set(['forcePublish', 'forceUnpublish']);
const UNPUBLISH_ORIGINS: ReadonlySet<ConflictOrigin> = new Set([
  'unpublish',
  'unpublishDiscard',
  'forceUnpublish',
]);

/**
 * 실패가 확인창으로 다룰 충돌이면 그 충돌을, 아니면 null을 돌려준다. 409라도 latest가 없거나(예상 밖 응답)
 * 다루지 않는 코드면 null이라, 호출한 쪽은 지금처럼 문구 안내만 한다(규약 1).
 */
export function conflictFrom(error: unknown, origin: ConflictOrigin): PendingConflict | null {
  if (!(error instanceof PostApiError) || !error.isConflict || !error.latest) return null;
  const { code, latest } = error;
  const action: ForceAction = UNPUBLISH_ORIGINS.has(origin) ? 'unpublish' : 'publish';
  if (code === FORCE_PUBLISH_CODE) {
    return { code, latest, allowApplyMine: false, retried: FORCED_ORIGINS.has(origin), action };
  }
  if (!isDialogCode(code)) return null;
  const allowApplyMine = !DISCARDING_ORIGINS.has(origin);
  return { code, latest, allowApplyMine, retried: false, action };
}

/** 비교의 서버 쪽: 강제 확인창은 최신 공개본(latest.post), 그 밖에는 편집을 다시 시작할 값(작업본이 있으면 작업본). */
function serverFieldsOf({ code, latest }: PendingConflict): EditorFields {
  return code === FORCE_PUBLISH_CODE ? fieldsFromPost(latest.post) : fieldsFromDetail(latest);
}

/**
 * 발행 글(revision)의 slug·Featured는 작업본에 담기지 않고 저장 즉시 반영되는 필드라, 작업본 요청으로는 "내 값"을 적용할 수 없다.
 * 그래서 비교·적용에서 내 버전도 서버 값으로 본다(비교 목록에 안 나오고 두 선택 모두 서버 값). 초안(draft)은 모든 필드를 저장하므로 그대로 둔다.
 */
function mineForMode(mine: EditorFields, server: EditorFields, mode: EditorMode): EditorFields {
  if (mode !== 'revision') return mine;
  return { ...mine, slug: server.slug, isFeatured: server.isFeatured };
}

export function conflictViewOf(
  pending: PendingConflict | null,
  mine: EditorFields,
  mode: EditorMode,
): ConflictView | null {
  if (!pending) return null;
  const { code, allowApplyMine, retried, action } = pending;
  const server = serverFieldsOf(pending);
  return { code, server, mine: mineForMode(mine, server, mode), allowApplyMine, retried, action };
}

/**
 * 남은 충돌과 확인창 열림 상태. 비동기 흐름이 렌더 사이의 최신 값을 보도록 pendingRef에도 같이 둔다.
 * [나중에]는 충돌을 남긴 채 확인창만 닫고, [충돌 다시 보기]는 같은 확인창을 다시 연다(규약 7).
 */
export function useConflictState() {
  const [pending, setPending] = useState<PendingConflict | null>(null);
  const [isOpen, setOpen] = useState(false);
  const pendingRef = useRef<PendingConflict | null>(null);

  const show = useCallback((next: PendingConflict) => {
    pendingRef.current = next;
    setPending(next);
    setOpen(true);
  }, []);

  const clear = useCallback(() => {
    pendingRef.current = null;
    setPending(null);
    setOpen(false);
  }, []);

  const postpone = useCallback(() => setOpen(false), []);

  const reopen = useCallback(() => {
    if (pendingRef.current) setOpen(true);
  }, []);

  /** 강제 확인창(발행·비공개)의 [취소]: 닫기만 한다. 작업본 저장은 충돌이 아니므로 자동저장은 그대로다(규약 9). */
  const cancelForcePublish = useCallback(() => {
    if (pendingRef.current?.code === FORCE_PUBLISH_CODE) clear();
  }, [clear]);

  return { pending, isOpen, pendingRef, show, clear, postpone, reopen, cancelForcePublish };
}

export type ConflictState = ReturnType<typeof useConflictState>;
