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
  slugReservedResponse,
  type AdminPostDetail,
} from '../../../../test/admin/post-editor-harness';

/**
 * M3-12b2 ① 선작성: 즉시 반영·비공개 API 호출 (지시서 "테스트 대상 인터페이스" post-api).
 * - setFeatured → PATCH .../featured, changeSlug → POST .../slug, changeSchedule → POST .../schedule,
 *   unpublishPost → POST .../unpublish (본문을 받고 AdminPostDetail을 돌려준다). 모두 CSRF 헤더.
 * - 409 SLUG_RESERVED 본문의 suggestions를 PostApiError.suggestions에 담는다.
 * - 즉시 반영 409(VERSION_CONFLICT·POST_NOT_PUBLISHED·POST_NOT_SCHEDULED)는 latest를 담는다.
 * openapi-fetch는 createClient 시점의 전역 fetch를 잡으므로 모의를 먼저 설치하고 모듈은 동적으로 불러온다.
 */

const http = installHttpMock();
const POST_ID = 12;

type Body = Record<string, unknown>;
type PostApiModule = {
  PostApiError: new (...args: never[]) => Error;
  setFeatured(
    id: number,
    body: { expectedVersion: number; isFeatured: boolean },
  ): Promise<AdminPostDetail>;
  changeSlug(id: number, body: { expectedVersion: number; slug: string }): Promise<AdminPostDetail>;
  changeSchedule(
    id: number,
    body: { expectedVersion: number; publishedAt: string },
  ): Promise<AdminPostDetail>;
  unpublishPost(id: number, body: Body): Promise<AdminPostDetail>;
};

async function loadApi(): Promise<PostApiModule> {
  const path = './post-api';
  return (await import(/* @vite-ignore */ path)) as unknown as PostApiModule;
}

const detailOf = (post = publishedPost({ version: 4 })): AdminPostDetail => ({ post, draft: null });
const latestOf = (): AdminPostDetail => ({
  post: publishedPost({ version: 7, slug: 'renamed-elsewhere' }),
  draft: postDraft({ version: 3 }),
});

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

describe('setFeatured', () => {
  it('PATCH .../featured 에 expectedVersion·isFeatured를 CSRF 헤더와 함께 보내고 글 상세를 돌려준다', async () => {
    const { setFeatured } = await loadApi();
    const detail = detailOf(publishedPost({ version: 4, isFeatured: true }));
    http.respondWith(() => jsonResponse(200, detail));

    const result = await setFeatured(POST_ID, { expectedVersion: 3, isFeatured: true });

    const [call] = http.callsTo(postPath(POST_ID, '/featured'), 'PATCH');
    expect(bodyJsonOf(call!)).toEqual({ expectedVersion: 3, isFeatured: true });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(result).toEqual(detail);
  });

  it.each(['VERSION_CONFLICT', 'POST_NOT_PUBLISHED'])('409 %s 는 latest를 담는다', async (code) => {
    const { setFeatured } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse(code, latest));

    const error = await caught(() =>
      setFeatured(POST_ID, { expectedVersion: 3, isFeatured: true }),
    );

    expect(error).toMatchObject({ name: 'PostApiError', status: 409, code, latest });
  });
});

describe('changeSlug', () => {
  it('POST .../slug 에 expectedVersion·slug를 CSRF 헤더와 함께 보내고 글 상세를 돌려준다', async () => {
    const { changeSlug } = await loadApi();
    const detail = detailOf(publishedPost({ version: 4, slug: 'new-address' }));
    http.respondWith(() => jsonResponse(200, detail));

    const result = await changeSlug(POST_ID, { expectedVersion: 3, slug: 'new-address' });

    const [call] = http.callsTo(postPath(POST_ID, '/slug'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({ expectedVersion: 3, slug: 'new-address' });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(result).toEqual(detail);
  });

  it('409 SLUG_RESERVED 본문의 suggestions를 PostApiError.suggestions에 담는다', async () => {
    const { changeSlug } = await loadApi();
    http.respondWith(() => slugReservedResponse(['taken-2', 'taken-3', 'taken-4']));

    const error = await caught(() => changeSlug(POST_ID, { expectedVersion: 3, slug: 'taken' }));

    expect(error).toMatchObject({
      name: 'PostApiError',
      status: 409,
      code: 'SLUG_RESERVED',
      suggestions: ['taken-2', 'taken-3', 'taken-4'],
    });
  });

  it('SLUG_RESERVED 본문에 suggestions가 없으면 undefined다', async () => {
    const { changeSlug } = await loadApi();
    http.respondWith(() => errorResponse(409, 'SLUG_RESERVED'));

    const error = await caught(() => changeSlug(POST_ID, { expectedVersion: 3, slug: 'taken' }));

    expect(error).toMatchObject({ status: 409, code: 'SLUG_RESERVED' });
    expect((error as { suggestions?: unknown }).suggestions).toBeUndefined();
  });

  it('409 VERSION_CONFLICT 는 latest를 담고 suggestions는 없다', async () => {
    const { changeSlug } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse('VERSION_CONFLICT', latest));

    const error = await caught(() => changeSlug(POST_ID, { expectedVersion: 3, slug: 'x' }));

    expect(error).toMatchObject({ status: 409, code: 'VERSION_CONFLICT', latest });
    expect((error as { suggestions?: unknown }).suggestions).toBeUndefined();
  });

  it('400 VALIDATION_FAILED 는 상태·코드만 담는다', async () => {
    const { changeSlug } = await loadApi();
    http.respondWith(() => errorResponse(400, 'VALIDATION_FAILED'));

    const error = await caught(() => changeSlug(POST_ID, { expectedVersion: 3, slug: 'x' }));

    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});

describe('changeSchedule', () => {
  it('POST .../schedule 에 expectedVersion·publishedAt을 CSRF 헤더와 함께 보내고 글 상세를 돌려준다', async () => {
    const { changeSchedule } = await loadApi();
    const at = '2027-01-15T00:30:00.000Z';
    const detail = detailOf(adminPost({ state: 'SCHEDULED', publishedAt: at, version: 2 }));
    http.respondWith(() => jsonResponse(200, detail));

    const result = await changeSchedule(POST_ID, { expectedVersion: 1, publishedAt: at });

    const [call] = http.callsTo(postPath(POST_ID, '/schedule'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({ expectedVersion: 1, publishedAt: at });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(result).toEqual(detail);
  });

  it.each(['VERSION_CONFLICT', 'POST_NOT_SCHEDULED'])('409 %s 는 latest를 담는다', async (code) => {
    const { changeSchedule } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse(code, latest));

    const error = await caught(() =>
      changeSchedule(POST_ID, { expectedVersion: 1, publishedAt: '2027-01-15T00:30:00.000Z' }),
    );

    expect(error).toMatchObject({ status: 409, code, latest });
  });
});

describe('unpublishPost', () => {
  it('작업본이 없으면 { expectedVersion } 만 보내고 글 상세(초안)를 돌려준다', async () => {
    const { unpublishPost } = await loadApi();
    const detail = detailOf(adminPost({ state: 'DRAFT', version: 4 }));
    http.respondWith(() => jsonResponse(200, detail));

    const result = await unpublishPost(POST_ID, { expectedVersion: 3 });

    const [call] = http.callsTo(postPath(POST_ID, '/unpublish'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({ expectedVersion: 3 });
    expect(hasCsrfHeader(call!)).toBe(true);
    expect(result).toEqual(detail);
  });

  it('합침은 mergeDraft·draftId·expectedDraftVersion을 그대로 보낸다', async () => {
    const { unpublishPost } = await loadApi();
    http.respondWith(() => jsonResponse(200, detailOf()));

    await unpublishPost(POST_ID, {
      expectedVersion: 3,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });

    const [call] = http.callsTo(postPath(POST_ID, '/unpublish'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({
      expectedVersion: 3,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });
  });

  it('강제 합침은 force·confirmedPostVersion을 함께 보낸다', async () => {
    const { unpublishPost } = await loadApi();
    http.respondWith(() => jsonResponse(200, detailOf()));

    await unpublishPost(POST_ID, {
      expectedVersion: 5,
      mergeDraft: true,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
      force: true,
      confirmedPostVersion: 5,
    });

    const [call] = http.callsTo(postPath(POST_ID, '/unpublish'), 'POST');
    expect(bodyJsonOf(call!)).toMatchObject({ force: true, confirmedPostVersion: 5 });
  });

  it('버림(mergeDraft: false)은 mergeDraft: false 를 그대로 보낸다', async () => {
    const { unpublishPost } = await loadApi();
    http.respondWith(() => jsonResponse(200, detailOf()));

    await unpublishPost(POST_ID, {
      expectedVersion: 3,
      mergeDraft: false,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });

    const [call] = http.callsTo(postPath(POST_ID, '/unpublish'), 'POST');
    expect(bodyJsonOf(call!)).toEqual({
      expectedVersion: 3,
      mergeDraft: false,
      draftId: DRAFT_ID,
      expectedDraftVersion: 2,
    });
  });

  it.each([
    'VERSION_CONFLICT',
    'DRAFT_EXISTS',
    'DRAFT_REPLACED',
    'DRAFT_BASE_OUTDATED',
    'POST_NOT_PUBLISHED',
  ])('409 %s 는 latest를 담는다', async (code) => {
    const { unpublishPost } = await loadApi();
    const latest = latestOf();
    http.respondWith(() => conflictResponse(code, latest));

    const error = await caught(() => unpublishPost(POST_ID, { expectedVersion: 3 }));

    expect(error).toMatchObject({ name: 'PostApiError', status: 409, code, latest });
  });

  it('500 실패는 상태를 담은 PostApiError다', async () => {
    const { unpublishPost } = await loadApi();
    http.respondWith(() => errorResponse(500, 'INTERNAL_ERROR'));

    const error = await caught(() => unpublishPost(POST_ID, { expectedVersion: 3 }));

    expect(error).toMatchObject({ name: 'PostApiError', status: 500 });
  });
});
