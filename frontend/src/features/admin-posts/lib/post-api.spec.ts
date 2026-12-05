import { beforeEach, describe, expect, it } from 'vitest';
import {
  bodyJsonOf,
  errorResponse,
  hasCsrfHeader,
  installHttpMock,
  jsonResponse,
} from '../../../../test/admin/browser-mocks';
import {
  adminPost,
  conflictResponse,
  DRAFT_ID,
  postDraft,
  postPath,
  publishedPost,
  type AdminPostDetail,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12b1 ① 선작성: 관리자 글 API 호출 PostApiError.latest·publishDraft (지시서 동작 규약 1, 테스트 대상 인터페이스).
 * - 충돌 409 본문(PostConflictErrorDto)의 latest(AdminPostDetail)를 PostApiError.latest에 담는다. 없으면 undefined.
 * - 생성자 세 번째 인자가 latest다.
 * - publishDraft(id, body)는 force·confirmedPostVersion을 그대로 보낸다.
 * openapi-fetch는 createClient 시점의 전역 fetch를 잡으므로 모의를 먼저 설치하고 모듈은 동적으로 불러온다.
 */

const http = installHttpMock();
const POST_ID = 12;

type PostApiModule = typeof import('./post-api');

async function loadApi(): Promise<PostApiModule> {
  const path = './post-api';
  return (await import(/* @vite-ignore */ path)) as PostApiModule;
}

const latestOf = (): AdminPostDetail => ({
  post: publishedPost({ version: 5, title: '서버의 지금 제목' }),
  draft: postDraft({ version: 3 }),
});

/** 던져진 오류를 잡는다. 던지지 않으면 실패한다. */
async function caught(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error('오류가 던져지지 않았다');
}

beforeEach(() => {
  http.reset();
});

describe('PostApiError.latest', () => {
  it('생성자 세 번째 인자로 latest를 받아 담고, 주지 않으면 undefined다', async () => {
    const { PostApiError } = await loadApi();
    // 구현 전에는 생성자 인자 수·latest 속성이 타입에 없다. 구현 뒤에도 같은 모양으로 읽는다.
    type WithLatest = Error & { isConflict: boolean; latest?: AdminPostDetail };
    const Construct = PostApiError as unknown as new (
      status: number,
      code: string | undefined,
      latest?: AdminPostDetail,
    ) => WithLatest;
    const latest = latestOf();

    const withLatest = new Construct(409, 'VERSION_CONFLICT', latest);
    const without = new Construct(409, 'VERSION_CONFLICT');

    expect(withLatest.latest).toEqual(latest);
    expect(withLatest.isConflict).toBe(true);
    expect(without.latest).toBeUndefined();
  });

  it.each([
    ['PATCH 초안 저장', 'VERSION_CONFLICT'],
    ['PUT 작업본 저장', 'DRAFT_EXISTS'],
    ['PUT 작업본 저장', 'POST_CHANGED'],
    ['PUT 작업본 저장', 'DRAFT_REPLACED'],
  ])('%s 409 %s: 본문의 latest를 PostApiError.latest에 채운다', async (name, code) => {
    const { sendSaveRequest, PostApiError } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse(code, latest));
    const request = name.startsWith('PATCH')
      ? { method: 'PATCH' as const, path: postPath(POST_ID), body: { expectedVersion: 3 } }
      : {
          method: 'PUT' as const,
          path: postPath(POST_ID, '/draft'),
          body: { title: 't', expectedPostVersion: 3 },
        };

    const error = await caught(() => sendSaveRequest(request, POST_ID));

    expect(error).toBeInstanceOf(PostApiError);
    expect(error).toMatchObject({ status: 409, code, latest });
  });

  it('초안 발행·수정사항 발행·작업본 폐기의 409도 latest를 담는다', async () => {
    const { publishPost, publishDraft, discardDraft } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse('VERSION_CONFLICT', latest));

    const errors = [
      await caught(() => publishPost(POST_ID, { expectedVersion: 3 })),
      await caught(() => publishDraft(POST_ID, { draftId: DRAFT_ID, expectedVersion: 2 })),
      await caught(() => discardDraft(POST_ID, { draftId: DRAFT_ID, version: 2 })),
    ];

    for (const error of errors) expect(error).toMatchObject({ status: 409, latest });
  });

  it('수정사항 발행의 DRAFT_BASE_OUTDATED 409도 latest를 담는다', async () => {
    const { publishDraft } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse('DRAFT_BASE_OUTDATED', latest));

    const error = await caught(() =>
      publishDraft(POST_ID, { draftId: DRAFT_ID, expectedVersion: 2 }),
    );

    expect(error).toMatchObject({ status: 409, code: 'DRAFT_BASE_OUTDATED', latest });
  });

  it('409인데 본문에 latest가 없으면 latest는 undefined다(예상 밖 응답)', async () => {
    const { sendSaveRequest } = await loadApi();
    http.respondWith(() => errorResponse(409, 'VERSION_CONFLICT'));

    const error = await caught(() =>
      sendSaveRequest(
        { method: 'PATCH', path: postPath(POST_ID), body: { expectedVersion: 3 } },
        POST_ID,
      ),
    );

    expect(error).toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect((error as { latest?: unknown }).latest).toBeUndefined();
  });

  it('409가 아닌 실패(500)에는 latest가 없다', async () => {
    const { sendSaveRequest } = await loadApi();
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));

    const error = await caught(() =>
      sendSaveRequest(
        { method: 'PATCH', path: postPath(POST_ID), body: { expectedVersion: 3 } },
        POST_ID,
      ),
    );

    expect(error).toMatchObject({ status: 500 });
    expect((error as { latest?: unknown }).latest).toBeUndefined();
  });
});

describe('publishDraft: 강제 발행 요청', () => {
  it('force·confirmedPostVersion·draftId·expectedVersion을 그대로 보낸다(CSRF 헤더 포함)', async () => {
    const { publishDraft } = await loadApi();
    http.respondWith(() => jsonResponse(200, { post: adminPost(), draft: null }));

    await publishDraft(POST_ID, {
      draftId: DRAFT_ID,
      expectedVersion: 2,
      force: true,
      confirmedPostVersion: 5,
    });

    const [call] = http.callsTo(postPath(POST_ID, '/draft/publish'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({
      draftId: DRAFT_ID,
      expectedVersion: 2,
      force: true,
      confirmedPostVersion: 5,
    });
    expect(hasCsrfHeader(call!)).toBe(true);
  });

  it('force를 주지 않으면 본문에 force·confirmedPostVersion이 없다', async () => {
    const { publishDraft } = await loadApi();
    http.respondWith(() => jsonResponse(200, { post: adminPost(), draft: null }));

    await publishDraft(POST_ID, { draftId: DRAFT_ID, expectedVersion: 2 });

    const [call] = http.callsTo(postPath(POST_ID, '/draft/publish'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({ draftId: DRAFT_ID, expectedVersion: 2 });
  });
});
