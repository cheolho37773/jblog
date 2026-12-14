import type { components } from '@/generated/api-types';
import type { AdminPostDetail, PostDraft } from './editor-fields';
import { isBadRequestFailure } from './error-messages';
import { fetchPostDetail, PostApiError, unpublishPost } from './post-api';

// 비공개 전환 요청 만들기·보내기 (지시서 M3-12b2 규약 7~9, 백엔드 §5.1 비공개 mergeDraft). 에디터와 글 목록이 함께 쓴다.

/** 작업본이 있는 글을 비공개로 바꿀 때 작업본을 어떻게 할지: 본문에 합침 / 버림. */
export type UnpublishChoice = 'merge' | 'discard';
export type UnpublishBody = components['schemas']['UnpublishPostDto'];

const HTTP_CONFLICT = 409;
const DRAFT_REPLACED_CODE = 'DRAFT_REPLACED';

export interface UnpublishBodyInput {
  /** 공개본 version(expectedVersion). */
  postVersion: number;
  /** 지금 작업본. 없으면 작업본 처리 필드를 싣지 않는다(서버는 작업본이 없을 때 그 필드를 400으로 거부한다). */
  draft: Pick<PostDraft, 'draftId' | 'version'> | null;
  choice?: UnpublishChoice;
  /** 강제 합침([그래도 비공개]): 확인창에 보인 공개본 version. */
  confirmedPostVersion?: number;
}

/**
 * 비공개 요청 본문. 작업본 처리를 골랐고 작업본이 있으면 합침·버림과 작업본 id·version을 싣는다.
 * 강제 합침은 확인창에 보인 공개본 version을 expectedVersion·confirmedPostVersion으로 함께 보낸다:
 * 서버는 expectedVersion이 지금 공개본 version과 같아야 받고, 확인창의 version이 바로 그 최신 공개본이다.
 * 그래서 확인창을 연 뒤 공개본이 또 바뀌면 VERSION_CONFLICT가 온다(에디터는 use-unpublish에서 재확인으로 다룬다).
 */
export function unpublishBodyOf(input: UnpublishBodyInput): UnpublishBody {
  const { postVersion, draft, choice, confirmedPostVersion } = input;
  if (!choice || !draft) return { expectedVersion: postVersion };
  const body: UnpublishBody = {
    expectedVersion: confirmedPostVersion ?? postVersion,
    mergeDraft: choice === 'merge',
    draftId: draft.draftId,
    expectedDraftVersion: draft.version,
  };
  if (confirmedPostVersion === undefined) return body;
  return { ...body, force: true, confirmedPostVersion };
}

/** 작업본 처리(mergeDraft)를 실어 보낸 요청인가. */
export const sentDraftChoice = (body: UnpublishBody) => body.mergeDraft !== undefined;

/** 글 상세를 다시 읽는다. 로그인이 풀린 경우(이동 중)만 그대로 던지고, 그 밖의 실패는 undefined. */
async function latestDetailOf(id: number): Promise<AdminPostDetail | undefined> {
  try {
    return await fetchPostDetail(id);
  } catch (error) {
    if (error instanceof PostApiError && error.isSignedOut) throw error;
    return undefined;
  }
}

/**
 * 에디터의 비공개 요청. 작업본 처리를 실어 보낸 요청이 400이면 그사이 다른 곳이 작업본을 폐기했을 수 있다
 * (서버는 작업본이 없으면 합침·버림 필드를 400으로 거부한다, 오케스트레이터 판정). 최신 상태를 다시 읽어 작업본이 없거나
 * 다른 작업본이면 그 상태를 latest로 하는 DRAFT_REPLACED 충돌로 바꿔 던진다(충돌 확인창이 M3-12b1 흐름으로 다룬다).
 * 작업본이 그대로거나 다시 읽지 못하면 원래 실패를 던진다. 어느 경우에도 자동으로 다시 보내지 않는다.
 */
export async function unpublishCheckingDraft(
  id: number,
  body: UnpublishBody,
): Promise<AdminPostDetail> {
  try {
    return await unpublishPost(id, body);
  } catch (error) {
    if (!sentDraftChoice(body) || !isBadRequestFailure(error)) throw error;
    const latest = await latestDetailOf(id);
    const replaced = latest !== undefined && latest.draft?.draftId !== body.draftId;
    if (!replaced) throw error;
    throw new PostApiError(HTTP_CONFLICT, DRAFT_REPLACED_CODE, latest);
  }
}
