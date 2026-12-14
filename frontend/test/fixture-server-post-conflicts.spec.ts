// @vitest-environment node
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { components } from '../src/generated/api-types';
import { ADMIN_LIST_IDS, ADMIN_SEED_PATH, createFixtureServer } from '../e2e/fixtures/server';

/**
 * M3-12b1 ① 선작성: 픽스처 API 서버의 관리자 글 충돌 흉내 (지시서 "HTTP (픽스처 E2E)", 계약 PostConflictErrorDto).
 * - 저장된(에디터용) 글의 충돌 409 본문에는 `latest`(그 시점 AdminPostDetail: post·draft)가 실린다.
 * - 수정사항 발행은 `force` + `confirmedPostVersion`을 지키는 강제 발행을 흉내 낸다(백엔드 §5.1).
 * - PATCH .../featured는 공개본만 바꾼다(Post.version+1, 작업본 유지). 테스트가 "공개본이 바뀐" 상황을 만드는 데 쓴다.
 * - 목록 고정 행의 409는 지금처럼 latest 없이 돌려준다(글 목록 행 동작은 바뀌지 않는다).
 */

const KEY = 'unit-test-internal-key-not-secret';
const ACCESS = { cookie: 'jb_at=fixture-dummy-access' };
const WRITE = { ...ACCESS, 'X-Requested-With': 'jblog', 'Content-Type': 'application/json' };
type Detail = components['schemas']['AdminPostDetailDto'];
type ConflictBody = { code: string; latest?: Detail };

let server: http.Server;
let base: string;

beforeAll(async () => {
  server = createFixtureServer(KEY);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const call = (path: string, method: string, body?: unknown) =>
  fetch(`${base}${path}`, {
    method,
    headers: WRITE,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function seed(body: object): Promise<Detail> {
  const res = await fetch(`${base}${ADMIN_SEED_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as Detail;
}

const detailOf = async (id: number) =>
  (await (await fetch(`${base}/api/admin/posts/${id}`, { headers: ACCESS })).json()) as Detail;

async function conflictOf(response: Response): Promise<ConflictBody> {
  expect(response.status).toBe(409);
  return (await response.json()) as ConflictBody;
}

const content = { title: '작업본 제목', contentMd: '작업본 본문', tags: [] };

describe('충돌 409의 latest', () => {
  it('초안 PATCH VERSION_CONFLICT: latest = 지금의 { post, draft: null }', async () => {
    const { post } = await seed({ state: 'DRAFT' });
    const saved = await call(`/api/admin/posts/${post.id}`, 'PATCH', {
      expectedVersion: post.version,
      title: '먼저 저장한 제목',
    });
    expect(saved.status).toBe(200);

    const body = await conflictOf(
      await call(`/api/admin/posts/${post.id}`, 'PATCH', {
        expectedVersion: post.version,
        title: '늦게 저장한 제목',
      }),
    );

    expect(body.code).toBe('VERSION_CONFLICT');
    expect(body.latest?.post).toMatchObject({
      id: post.id,
      title: '먼저 저장한 제목',
      version: post.version + 1,
    });
    expect(body.latest?.draft).toBeNull();
  });

  it('작업본 최초 생성 POST_CHANGED·DRAFT_EXISTS와 재저장 DRAFT_REPLACED·VERSION_CONFLICT가 모두 latest를 싣는다', async () => {
    const { post } = await seed({ state: 'PUBLISHED' });

    const postChanged = await conflictOf(
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        expectedPostVersion: post.version + 4,
      }),
    );
    expect(postChanged.code).toBe('POST_CHANGED');
    expect(postChanged.latest?.post).toMatchObject({ id: post.id, version: post.version });
    expect(postChanged.latest?.draft).toBeNull();

    const first = (await (
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        expectedPostVersion: post.version,
      })
    ).json()) as Detail;

    const exists = await conflictOf(
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        expectedPostVersion: post.version,
      }),
    );
    expect(exists.code).toBe('DRAFT_EXISTS');
    expect(exists.latest?.draft).toMatchObject({ draftId: first.draft!.draftId, version: 1 });

    const replaced = await conflictOf(
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        draftId: '11111111-2222-4333-8444-555555555555',
        expectedVersion: 1,
      }),
    );
    expect(replaced.code).toBe('DRAFT_REPLACED');
    expect(replaced.latest?.draft?.draftId).toBe(first.draft!.draftId);

    const stale = await conflictOf(
      await call(`/api/admin/posts/${post.id}/draft`, 'PUT', {
        ...content,
        draftId: first.draft!.draftId,
        expectedVersion: 9,
      }),
    );
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.latest?.draft).toMatchObject({ draftId: first.draft!.draftId, version: 1 });
  });

  it('초안 발행·수정사항 발행·작업본 폐기의 충돌도 latest를 싣는다', async () => {
    const draftPost = await seed({ state: 'DRAFT' });
    const published = await seed({ state: 'PUBLISHED', withDraft: true });
    const draftId = published.draft!.draftId;

    const publish = await conflictOf(
      await call(`/api/admin/posts/${draftPost.post.id}/publish`, 'POST', { expectedVersion: 99 }),
    );
    const publishDraft = await conflictOf(
      await call(`/api/admin/posts/${published.post.id}/draft/publish`, 'POST', {
        draftId,
        expectedVersion: 99,
      }),
    );
    const discard = await conflictOf(
      await call(
        `/api/admin/posts/${published.post.id}/draft?draftId=${draftId}&expectedVersion=99`,
        'DELETE',
      ),
    );

    expect(publish.latest?.post.id).toBe(draftPost.post.id);
    expect(publishDraft.latest?.draft?.draftId).toBe(draftId);
    expect(discard.latest?.draft?.draftId).toBe(draftId);
  });

  it('목록 고정 행(충돌 재현 글)의 409는 지금처럼 latest가 없다', async () => {
    const body = await conflictOf(
      await call(`/api/admin/posts/${ADMIN_LIST_IDS.conflict}/publish`, 'POST', {
        expectedVersion: 1,
      }),
    );

    expect(body.latest).toBeUndefined();
  });
});

describe('PATCH .../featured: 공개본만 바꾸기', () => {
  it('Post.version을 1 올리고 isFeatured를 바꾸며 작업본은 그대로 둔다(CSRF 필요)', async () => {
    const seeded = await seed({ state: 'PUBLISHED', withDraft: true });
    const { post, draft } = seeded;

    const withoutCsrf = await fetch(`${base}/api/admin/posts/${post.id}/featured`, {
      method: 'PATCH',
      headers: { ...ACCESS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion: post.version, isFeatured: true }),
    });
    expect(withoutCsrf.status).toBe(403);

    const changed = await call(`/api/admin/posts/${post.id}/featured`, 'PATCH', {
      expectedVersion: post.version,
      isFeatured: true,
    });

    expect(changed.status).toBe(200);
    const body = (await changed.json()) as Detail;
    expect(body.post).toMatchObject({ isFeatured: true, version: post.version + 1 });
    expect(body.draft).toEqual(draft);
    expect(await detailOf(post.id)).toEqual(body);
  });

  it('expectedVersion이 다르면 409 VERSION_CONFLICT(+latest)다', async () => {
    const { post } = await seed({ state: 'PUBLISHED' });

    const body = await conflictOf(
      await call(`/api/admin/posts/${post.id}/featured`, 'PATCH', {
        expectedVersion: post.version + 3,
        isFeatured: true,
      }),
    );

    expect(body.code).toBe('VERSION_CONFLICT');
    expect(body.latest?.post.version).toBe(post.version);
  });
});

describe('수정사항 발행: DRAFT_BASE_OUTDATED와 강제 발행', () => {
  async function outdated() {
    const seeded = await seed({ state: 'PUBLISHED', withDraft: true });
    const { post, draft } = seeded;
    await call(`/api/admin/posts/${post.id}/featured`, 'PATCH', {
      expectedVersion: post.version,
      isFeatured: true,
    });
    return {
      id: post.id,
      draftId: draft!.draftId,
      draftVersion: draft!.version,
      postVersion: post.version,
    };
  }

  it('공개본이 바뀐 뒤 평범한 수정사항 발행은 409 DRAFT_BASE_OUTDATED(+지금 공개본 latest)다', async () => {
    const { id, draftId, draftVersion, postVersion } = await outdated();

    const body = await conflictOf(
      await call(`/api/admin/posts/${id}/draft/publish`, 'POST', {
        draftId,
        expectedVersion: draftVersion,
      }),
    );

    expect(body.code).toBe('DRAFT_BASE_OUTDATED');
    expect(body.latest?.post.version).toBe(postVersion + 1);
    expect(body.latest?.draft?.draftId).toBe(draftId);
  });

  it('force + confirmedPostVersion이 지금 공개본 버전과 같으면 발행한다', async () => {
    const { id, draftId, draftVersion, postVersion } = await outdated();

    const forced = await call(`/api/admin/posts/${id}/draft/publish`, 'POST', {
      draftId,
      expectedVersion: draftVersion,
      force: true,
      confirmedPostVersion: postVersion + 1,
    });

    expect(forced.status).toBe(200);
    const body = (await forced.json()) as Detail;
    expect(body.draft).toBeNull();
    expect(body.post).toMatchObject({ title: expect.stringContaining('(작업본)') });
    expect(body.post.version).toBe(postVersion + 2);
  });

  it('force여도 confirmedPostVersion이 지금 공개본 버전과 다르면 다시 409 DRAFT_BASE_OUTDATED(재확인)다', async () => {
    const { id, draftId, draftVersion, postVersion } = await outdated();

    const body = await conflictOf(
      await call(`/api/admin/posts/${id}/draft/publish`, 'POST', {
        draftId,
        expectedVersion: draftVersion,
        force: true,
        confirmedPostVersion: postVersion,
      }),
    );

    expect(body.code).toBe('DRAFT_BASE_OUTDATED');
    expect(body.latest?.post.version).toBe(postVersion + 1);
  });

  it('force여도 draftId·작업본 버전 검사는 그대로다(VERSION_CONFLICT)', async () => {
    const { id, draftId, draftVersion, postVersion } = await outdated();

    const body = await conflictOf(
      await call(`/api/admin/posts/${id}/draft/publish`, 'POST', {
        draftId,
        expectedVersion: draftVersion + 5,
        force: true,
        confirmedPostVersion: postVersion + 1,
      }),
    );

    expect(body.code).toBe('VERSION_CONFLICT');
  });
});
