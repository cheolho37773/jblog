'use client';

import { useCallback, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { AdminPost, AdminPostDetail } from '../lib/editor-fields';
import {
  failureMessage,
  INSTANT_CONFLICT_MESSAGE,
  isBadRequestFailure,
  isConflictFailure,
  isSignedOutFailure,
} from '../lib/error-messages';
import {
  changeSchedule as requestScheduleChange,
  changeSlug as requestSlugChange,
  PostApiError,
  setFeatured as requestFeatured,
} from '../lib/post-api';
import type { ServerSnapshot } from './use-post-editor';

// 발행 글(revision)의 즉시 반영 필드 Featured·주소·예약 시각 (지시서 M3-12b2 규약 1~6, 프론트 §7.3 PublishPanel 필드별 동작).
// 작업본을 거치지 않고 공개본에 바로 반영한다. 요청은 저장·발행과 같은 줄(runExclusive)로 하나씩 보내고,
// 성공하면 공개본 스냅샷과 그 필드의 화면 값만 바꾼다. 작업본 스냅샷·편집 중 내용은 그대로 두고, 작업본 쪽 충돌은
// 다음 저장에서 M3-12b1 흐름이 다룬다. 실패 뒤에는 자동으로 다시 보내지 않는다.

export type SlugChangeResult = 'ok' | 'reserved' | 'invalid' | 'failed';
export type ScheduleChangeResult = 'ok' | 'invalid' | 'failed';

const NOTICES = {
  featured: 'Featured를 바꿨습니다.',
  slug: '주소를 바꿨습니다.',
  schedule: '예약 시각을 바꿨습니다.',
} as const;

const SLUG_RESERVED_CODE = 'SLUG_RESERVED';
const VERSION_CONFLICT_CODE = 'VERSION_CONFLICT';

/** 요청 하나의 결과: 응답(글 상세)과 그 요청이 보낸 공개본 version(expectedVersion), 또는 실패. */
type Settled = { detail: AdminPostDetail; sentVersion: number } | { error: unknown };
type InstantRequest = (post: AdminPost) => Promise<AdminPostDetail>;

/**
 * 즉시 반영으로 받은 공개본. mine은 내 요청이 반영된 응답(sentVersion = 보낸 expectedVersion), latest는 버전 충돌
 * (VERSION_CONFLICT)로 받은 다른 곳의 최신 공개본이다. 에디터는 둘을 달리 다룬다: 편집 내용의 기준 version은
 * mine일 때만 올릴 수 있다(백엔드 §5.1, M3-12b2 Codex r2).
 */
export type InstantPostResult =
  { source: 'mine'; post: AdminPost; sentVersion: number } | { source: 'latest'; post: AdminPost };

/** usePostEditor가 넘기는 에디터 내부 도구. 모두 렌더 사이에 같은 함수다. */
export interface InstantFieldsDeps {
  snapshotRef: RefObject<ServerSnapshot>;
  /** 편집 세션 표(판정 12). 응답을 받았을 때 화면이 이미 닫혔으면 아무것도 하지 않는다. */
  beginSession(): () => boolean;
  /** 저장·발행과 같은 줄에서 요청 하나를 보낸다. 다른 요청이 진행 중이면 보내지 않고 undefined. */
  runExclusive<T>(work: () => Promise<T>): Promise<T | undefined>;
  /** 진행 중인 서버 요청이 끝나기를 기다린다. */
  waitForOperation(): Promise<void>;
  /** 발행·폐기·비공개 흐름으로 편집이 잠겨 있는가. */
  isLocked(): boolean;
  /** 공개본(응답 또는 충돌의 latest)으로 스냅샷과 slug·Featured 화면 값만 맞춘다. */
  applyServerPost(result: InstantPostResult): void;
  setAlertMessage: Dispatch<SetStateAction<string | null>>;
  stopAutosave(): void;
  /** 요청 중에 들어온 편집이 있으면 자동저장을 다시 예약한다(요청 중에는 예약하지 않으므로). */
  resumeAfterRequest(): void;
  /** 성공 안내(aria-live="polite"). null이면 지운다. */
  notify(message: string | null): void;
}

const isSlugReserved = (error: unknown): error is PostApiError =>
  error instanceof PostApiError && error.isConflict && error.code === SLUG_RESERVED_CODE;

/** 공개본 버전 충돌이고 서버의 최신 상태(latest)가 함께 왔으면 그 상태. */
function latestOfVersionConflict(error: unknown): AdminPostDetail | undefined {
  if (!(error instanceof PostApiError) || error.code !== VERSION_CONFLICT_CODE) return undefined;
  return error.latest;
}

export function useInstantFields(deps: InstantFieldsDeps) {
  const {
    snapshotRef,
    beginSession,
    runExclusive,
    waitForOperation,
    isLocked,
    applyServerPost,
    setAlertMessage,
    stopAutosave,
    resumeAfterRequest,
    notify,
  } = deps;
  const [instantPending, setInstantPending] = useState(false);
  // 요청 중 체크박스에 보일 값(고른 값). 응답이 오면 지우고 서버 값(성공·실패 모두)을 보인다(규약 4).
  const [pendingFeatured, setPendingFeatured] = useState<boolean | null>(null);
  const [slugSuggestions, setSlugSuggestions] = useState<string[]>([]);

  /** 즉시 반영 대상 공개본. 발행 글(revision)이 아니거나 편집이 잠겨 있으면 null(규약 1·2). */
  const targetPost = useCallback(() => {
    const { mode, post } = snapshotRef.current;
    return mode === 'revision' && !isLocked() ? post : null;
  }, [isLocked, snapshotRef]);

  /**
   * 진행 중인 요청(자동저장 등)이 끝나기를 기다린 뒤 요청 하나를 보내고, settle로 결과를 반영한다(규약 2).
   * expectedVersion에 쓸 공개본은 기다린 뒤의 지금 값이다. 보내지 못했거나 화면이 닫혔으면 undefined.
   */
  const runInstant = useCallback(
    async <R>(request: InstantRequest, settle: (settled: Settled) => R): Promise<R | undefined> => {
      if (!targetPost()) return undefined;
      const ended = beginSession();
      setInstantPending(true);
      notify(null);
      try {
        await waitForOperation();
        const post = targetPost();
        if (ended() || !post) return undefined;
        const settled = await runExclusive(async (): Promise<Settled> => {
          try {
            return { detail: await request(post), sentVersion: post.version };
          } catch (error) {
            return { error };
          }
        });
        if (!settled || ended()) return undefined;
        return settle(settled);
      } finally {
        if (!ended()) {
          setInstantPending(false);
          resumeAfterRequest();
        }
      }
    },
    [beginSession, notify, resumeAfterRequest, runExclusive, targetPost, waitForOperation],
  );

  /**
   * 즉시 반영 실패를 알린다(규약 3). 공개본 버전 충돌이면 화면을 서버의 최신 값으로 맞추고 다시 시도하게 한다.
   * 이때 최신으로 맞추는 것은 즉시 반영용 공개본과 그 필드뿐이다. 다른 곳이 바꾼 본문은 내 편집과 비교해야 하므로
   * 편집 내용의 기준 version은 그대로 두어, 작업본이 없으면 다음 저장이 POST_CHANGED 확인창을 거치게 한다(Codex r2).
   * 글 상태가 바뀐 409(POST_NOT_PUBLISHED·POST_NOT_SCHEDULED 등)는 지금 화면의 전제가 깨진 것이라 자동저장도 멈춘다.
   * 로그인 페이지로 이동 중(401)이면 알리지 않는다.
   */
  const reportFailure = useCallback(
    (error: unknown) => {
      if (isSignedOutFailure(error)) return;
      const latest = latestOfVersionConflict(error);
      if (latest) {
        applyServerPost({ source: 'latest', post: latest.post });
        setAlertMessage(INSTANT_CONFLICT_MESSAGE);
        return;
      }
      if (isConflictFailure(error)) stopAutosave();
      setAlertMessage(failureMessage(error));
    },
    [applyServerPost, setAlertMessage, stopAutosave],
  );

  /** 응답을 반영한다. 성공이면 true(공개본·필드 값을 바꾸고 알린다), 실패면 알리고 false. */
  const settleCommon = useCallback(
    (settled: Settled, notice: string): boolean => {
      if ('error' in settled) {
        reportFailure(settled.error);
        return false;
      }
      const { detail, sentVersion } = settled;
      applyServerPost({ source: 'mine', post: detail.post, sentVersion });
      // 앞선 즉시 반영 충돌 안내는 이번 성공으로 풀렸다. 그 밖의 안내(저장 실패 등)는 그대로 둔다.
      setAlertMessage((current) => (current === INSTANT_CONFLICT_MESSAGE ? null : current));
      notify(notice);
      return true;
    },
    [applyServerPost, notify, reportFailure, setAlertMessage],
  );

  /** Featured 토글: 바꾸면 바로 보낸다(규약 4). 요청 중에는 고른 값을 보이고, 끝나면 서버 값을 보인다. */
  const setFeatured = useCallback(
    async (isFeatured: boolean): Promise<void> => {
      setPendingFeatured(isFeatured);
      await runInstant(
        (post) => requestFeatured(post.id, { expectedVersion: post.version, isFeatured }),
        (settled) => settleCommon(settled, NOTICES.featured),
      );
      setPendingFeatured(null);
    },
    [runInstant, settleCommon],
  );

  /**
   * 주소 변경(규약 5). 예약된 주소(SLUG_RESERVED)·형식 거부(400)는 확인창 안에서 알리도록 결과로만 돌려주고,
   * 그 밖의 실패는 편집 화면에 알린다('failed' — 확인창은 닫는다).
   */
  const changeSlug = useCallback(
    async (slug: string): Promise<SlugChangeResult> => {
      const result = await runInstant(
        (post) => requestSlugChange(post.id, { expectedVersion: post.version, slug }),
        (settled): SlugChangeResult => {
          if ('error' in settled && isSlugReserved(settled.error)) {
            setSlugSuggestions(settled.error.suggestions ?? []);
            return 'reserved';
          }
          if ('error' in settled && isBadRequestFailure(settled.error)) return 'invalid';
          return settleCommon(settled, NOTICES.slug) ? 'ok' : 'failed';
        },
      );
      return result ?? 'failed';
    },
    [runInstant, settleCommon],
  );

  /** 예약 시각 변경(규약 6). 미래가 아니라는 거부(400)는 확인창 안에서 알리도록 결과로만 돌려준다. */
  const changeSchedule = useCallback(
    async (publishedAt: string): Promise<ScheduleChangeResult> => {
      const result = await runInstant(
        (post) => requestScheduleChange(post.id, { expectedVersion: post.version, publishedAt }),
        (settled): ScheduleChangeResult => {
          if ('error' in settled && isBadRequestFailure(settled.error)) return 'invalid';
          return settleCommon(settled, NOTICES.schedule) ? 'ok' : 'failed';
        },
      );
      return result ?? 'failed';
    },
    [runInstant, settleCommon],
  );

  return {
    setFeatured,
    changeSlug,
    slugSuggestions,
    changeSchedule,
    instantPending,
    pendingFeatured,
  };
}
