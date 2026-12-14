// @vitest-environment node
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { components } from '../src/generated/api-types';
import { ADMIN_LIST_IDS, ADMIN_SEED_PATH, createFixtureServer } from '../e2e/fixtures/server';

/**
 * M3-12b2 ① 선작성: 픽스처 API 서버의 즉시 반영·비공개 흉내가 계약과 같다 (지시서 "HTTP (픽스처 E2E)").
 * - POST .../slug: 형식 아니면 400, 예약된 주소(다른 글의 현재·이전 주소)는 409 SLUG_RESERVED + suggestions(latest 없음),
 *   성공하면 Post.version+1·작업본 유지·이전 주소 예약. POST_NOT_PUBLISHED·VERSION_CONFLICT는 latest를 싣는다.
 * - POST .../schedule: 미래만(아니면 400), 예약 글만(아니면 409 POST_NOT_SCHEDULED + latest), 성공하면 version+1.
 * - POST .../unpublish: 작업본이 있으면 mergeDraft·draftId·expectedDraftVersion 필수(없으면 DRAFT_EXISTS), 합침은 기준 검사·force 규칙,
 *   성공하면 초안 + 작업본 없음. 작업본이 없을 때 합침 필드를 보내면 400. 목록 고정 행(작업본 있는 행 포함)도 같은 규칙이다.
 */

const KEY = 'unit-test-internal-key-not-secret';
const ACCESS = { cookie: 'jb_at=fixture-dummy-access' };
const WRITE = { ...ACCESS, 'X-Requested-With': 'jblog', 'Content-Type': 'application/json' };
type Detail = components['schemas']['AdminPostDetailDto'];
type ErrorBody = { code: string; latest?: Detail; suggestions?: string[] };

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

async function rejected(response: Response, status: number): Promise<ErrorBody> {
  expect(response.status).toBe(status);
  return (await response.json()) as ErrorBody;
}

const slugOf = (id: number, body: object) => call(`/api/admin/posts/${id}/slug`, 'POST', body);
const scheduleOf = (id: number, body: object) =>
  call(`/api/admin/posts/${id}/schedule`, 'POST', body);
const unpublishOf = (id: number, body: object) =>
  call(`/api/admin/posts/${id}/unpublish`, 'POST', body);
const FUTURE = '2030-01-01T00:00:00.000Z';

describe('POST .../slug', () => {
  it('성공하면 새 주소·version+1이고 작업본은 그대로이며, 이전 주소는 다른 글이 쓸 수 없다', async () => {
    const mine = await seed({ state: 'PUBLISHED', withDraft: true });
    const other = await seed({ state: 'PUBLISHED' });

    const changed = await slugOf(mine.post.id, {
      expectedVersion: mine.post.version,
      slug: 'fixture-instant-new',
    });

    expect(changed.status).toBe(200);
    const detail = (await changed.json()) as Detail;
    expect(detail.post).toMatchObject({
      slug: 'fixture-instant-new',
      version: mine.post.version + 1,
    });
    expect(detail.draft).toEqual(mine.draft);
    const taken = await rejected(
      await slugOf(other.post.id, {
        expectedVersion: other.post.version,
        slug: mine.post.slug,
      }),
      409,
    );
    expect(taken.code).toBe('SLUG_RESERVED');
    expect(taken.suggestions).toEqual([
      `${mine.post.slug}-2`,
      `${mine.post.slug}-3`,
      `${mine.post.slug}-4`,
    ]);
    expect(taken.latest).toBeUndefined();
  });

  it('다른 글의 현재 주소는 SLUG_RESERVED(제안 3개, 비어 있는 접미사만)', async () => {
    const mine = await seed({ state: 'PUBLISHED' });
    const other = await seed({ state: 'PUBLISHED' });

    const body = await rejected(
      await slugOf(mine.post.id, { expectedVersion: mine.post.version, slug: other.post.slug }),
      409,
    );

    expect(body.code).toBe('SLUG_RESERVED');
    expect(body.suggestions).toHaveLength(3);
    expect(body.suggestions![0]).toBe(`${other.post.slug}-2`);
  });

  it('형식이 아니면 400 VALIDATION_FAILED', async () => {
    const { post } = await seed({ state: 'PUBLISHED' });

    for (const slug of ['Bad Slug', '', '한글']) {
      const body = await rejected(
        await slugOf(post.id, { expectedVersion: post.version, slug }),
        400,
      );
      expect(body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('VERSION_CONFLICT·POST_NOT_PUBLISHED는 latest를 싣는다', async () => {
    const published = await seed({ state: 'PUBLISHED' });
    const draft = await seed({ state: 'DRAFT' });

    const stale = await rejected(
      await slugOf(published.post.id, {
        expectedVersion: published.post.version + 5,
        slug: 'any-slug-1',
      }),
      409,
    );
    const notPublished = await rejected(
      await slugOf(draft.post.id, { expectedVersion: draft.post.version, slug: 'any-slug-2' }),
      409,
    );

    expect(stale).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(stale.latest?.post.id).toBe(published.post.id);
    expect(notPublished).toMatchObject({ code: 'POST_NOT_PUBLISHED' });
    expect(notPublished.latest?.post.id).toBe(draft.post.id);
  });
});

describe('POST .../schedule', () => {
  it('예약 글의 시각을 바꾸면 version+1, 작업본은 그대로다', async () => {
    const { post, draft } = await seed({ state: 'SCHEDULED', withDraft: true });

    const changed = await scheduleOf(post.id, {
      expectedVersion: post.version,
      publishedAt: FUTURE,
    });

    expect(changed.status).toBe(200);
    const detail = (await changed.json()) as Detail;
    expect(detail.post).toMatchObject({ publishedAt: FUTURE, version: post.version + 1 });
    expect(detail.draft).toEqual(draft);
  });

  it('과거·지금이면 400 VALIDATION_FAILED', async () => {
    const { post } = await seed({ state: 'SCHEDULED' });

    for (const publishedAt of [
      '2020-01-01T00:00:00.000Z',
      new Date().toISOString(),
      'not-a-date',
    ]) {
      const body = await rejected(
        await scheduleOf(post.id, { expectedVersion: post.version, publishedAt }),
        400,
      );
      expect(body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('예약 글이 아니면 409 POST_NOT_SCHEDULED(latest), 버전이 다르면 VERSION_CONFLICT(latest)', async () => {
    const published = await seed({ state: 'PUBLISHED' });
    const scheduled = await seed({ state: 'SCHEDULED' });

    const notScheduled = await rejected(
      await scheduleOf(published.post.id, {
        expectedVersion: published.post.version,
        publishedAt: FUTURE,
      }),
      409,
    );
    const stale = await rejected(
      await scheduleOf(scheduled.post.id, {
        expectedVersion: scheduled.post.version + 3,
        publishedAt: FUTURE,
      }),
      409,
    );

    expect(notScheduled.code).toBe('POST_NOT_SCHEDULED');
    expect(notScheduled.latest?.post.id).toBe(published.post.id);
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.latest?.post.id).toBe(scheduled.post.id);
  });
});

describe('POST .../unpublish (저장된 글)', () => {
  it('작업본이 없으면 { expectedVersion }으로 초안이 되고 version+1이다', async () => {
    const { post } = await seed({ state: 'PUBLISHED' });

    const res = await unpublishOf(post.id, { expectedVersion: post.version });

    expect(res.status).toBe(200);
    const detail = (await res.json()) as Detail;
    expect(detail.post).toMatchObject({ state: 'DRAFT', version: post.version + 1 });
    expect(detail.draft).toBeNull();
  });

  it('작업본이 없는데 합침 필드를 보내면 400', async () => {
    const { post } = await seed({ state: 'PUBLISHED' });

    const body = await rejected(
      await unpublishOf(post.id, { expectedVersion: post.version, mergeDraft: false }),
      400,
    );

    expect(body.code).toBe('VALIDATION_FAILED');
  });

  it('작업본이 있는데 mergeDraft 등이 없으면 409 DRAFT_EXISTS(latest)', async () => {
    const { post, draft } = await seed({ state: 'PUBLISHED', withDraft: true });

    const body = await rejected(await unpublishOf(post.id, { expectedVersion: post.version }), 409);

    expect(body.code).toBe('DRAFT_EXISTS');
    expect(body.latest?.draft?.draftId).toBe(draft!.draftId);
  });

  it('합침: 작업본 내용이 공개본이 되고 초안·작업본 없음, version은 한 번만 오른다', async () => {
    const { post, draft } = await seed({ state: 'PUBLISHED', withDraft: true });

    const res = await unpublishOf(post.id, {
      expectedVersion: post.version,
      mergeDraft: true,
      draftId: draft!.draftId,
      expectedDraftVersion: draft!.version,
    });

    expect(res.status).toBe(200);
    const detail = (await res.json()) as Detail;
    expect(detail.post).toMatchObject({
      state: 'DRAFT',
      version: post.version + 1,
      contentMd: draft!.contentMd,
    });
    expect(detail.draft).toBeNull();
  });

  it('버림: 공개본 내용 그대로 초안이 되고 작업본은 없어진다', async () => {
    const { post, draft } = await seed({ state: 'PUBLISHED', withDraft: true });

    const res = await unpublishOf(post.id, {
      expectedVersion: post.version,
      mergeDraft: false,
      draftId: draft!.draftId,
      expectedDraftVersion: draft!.version,
    });

    const detail = (await res.json()) as Detail;
    expect(detail.post).toMatchObject({ state: 'DRAFT', contentMd: post.contentMd });
    expect(detail.draft).toBeNull();
  });

  it('draftId·작업본 version이 다르면 DRAFT_REPLACED·VERSION_CONFLICT', async () => {
    const { post, draft } = await seed({ state: 'PUBLISHED', withDraft: true });
    const base = { expectedVersion: post.version, mergeDraft: false };

    const replaced = await rejected(
      await unpublishOf(post.id, {
        ...base,
        draftId: '00000000-0000-4000-8000-000000000000',
        expectedDraftVersion: draft!.version,
      }),
      409,
    );
    const stale = await rejected(
      await unpublishOf(post.id, {
        ...base,
        draftId: draft!.draftId,
        expectedDraftVersion: draft!.version + 4,
      }),
      409,
    );

    expect(replaced).toMatchObject({ code: 'DRAFT_REPLACED' });
    expect(stale).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(stale.latest?.draft?.draftId).toBe(draft!.draftId);
  });

  it('합침은 공개본이 작업본 기준과 다르면 DRAFT_BASE_OUTDATED, force는 확인한 version이 지금과 같을 때만 통과한다', async () => {
    const { post, draft } = await seed({ state: 'PUBLISHED', withDraft: true });
    const featured = await call(`/api/admin/posts/${post.id}/featured`, 'PATCH', {
      expectedVersion: post.version,
      isFeatured: true,
    });
    const current = ((await featured.json()) as Detail).post;
    const merge = {
      expectedVersion: current.version,
      mergeDraft: true,
      draftId: draft!.draftId,
      expectedDraftVersion: draft!.version,
    };

    const outdated = await rejected(await unpublishOf(post.id, merge), 409);
    const stillOld = await rejected(
      await unpublishOf(post.id, { ...merge, force: true, confirmedPostVersion: post.version }),
      409,
    );
    const forced = await unpublishOf(post.id, {
      ...merge,
      force: true,
      confirmedPostVersion: current.version,
    });

    expect(outdated.code).toBe('DRAFT_BASE_OUTDATED');
    expect(outdated.latest?.post.version).toBe(current.version);
    expect(stillOld.code).toBe('DRAFT_BASE_OUTDATED');
    expect(forced.status).toBe(200);
    expect(((await forced.json()) as Detail).post.state).toBe('DRAFT');
  });

  it('force·confirmedPostVersion 조합이 틀리면 400(force 없이 confirmed, 버림에 force)', async () => {
    const { post, draft } = await seed({ state: 'PUBLISHED', withDraft: true });
    const choice = { draftId: draft!.draftId, expectedDraftVersion: draft!.version };

    const confirmedOnly = await unpublishOf(post.id, {
      expectedVersion: post.version,
      mergeDraft: true,
      ...choice,
      confirmedPostVersion: post.version,
    });
    const forceOnDiscard = await unpublishOf(post.id, {
      expectedVersion: post.version,
      mergeDraft: false,
      ...choice,
      force: true,
      confirmedPostVersion: post.version,
    });

    expect(confirmedOnly.status).toBe(400);
    expect(forceOnDiscard.status).toBe(400);
  });

  it('초안은 409 POST_NOT_PUBLISHED(latest), 버전이 다르면 VERSION_CONFLICT(latest)', async () => {
    const draft = await seed({ state: 'DRAFT' });
    const published = await seed({ state: 'PUBLISHED' });

    const notPublished = await rejected(
      await unpublishOf(draft.post.id, { expectedVersion: draft.post.version }),
      409,
    );
    const stale = await rejected(
      await unpublishOf(published.post.id, { expectedVersion: published.post.version + 2 }),
      409,
    );

    expect(notPublished.code).toBe('POST_NOT_PUBLISHED');
    expect(notPublished.latest?.post.id).toBe(draft.post.id);
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.latest?.post.id).toBe(published.post.id);
  });
});

describe('POST .../unpublish (목록 고정 행)', () => {
  const editing = async () => {
    const detail = (await (
      await fetch(`${base}/api/admin/posts/${ADMIN_LIST_IDS.editing}`, { headers: ACCESS })
    ).json()) as Detail;
    return detail;
  };

  it('작업본이 있는 행: 합침·버림 선택이 있으면 200(초안), 없으면 409 DRAFT_EXISTS', async () => {
    const { post, draft } = await editing();

    const missing = await rejected(
      await unpublishOf(ADMIN_LIST_IDS.editing, { expectedVersion: post.version }),
      409,
    );
    const merged = await unpublishOf(ADMIN_LIST_IDS.editing, {
      expectedVersion: post.version,
      mergeDraft: true,
      draftId: draft!.draftId,
      expectedDraftVersion: draft!.version,
    });
    const discarded = await unpublishOf(ADMIN_LIST_IDS.editing, {
      expectedVersion: post.version,
      mergeDraft: false,
      draftId: draft!.draftId,
      expectedDraftVersion: draft!.version,
    });

    expect(missing.code).toBe('DRAFT_EXISTS');
    expect(merged.status).toBe(200);
    expect(((await merged.json()) as Detail).post.state).toBe('DRAFT');
    expect(discarded.status).toBe(200);
  });

  it('작업본 id가 다르면 DRAFT_REPLACED, 작업본이 없는 행에 합침 필드를 보내면 400', async () => {
    const { post } = await editing();

    const replaced = await rejected(
      await unpublishOf(ADMIN_LIST_IDS.editing, {
        expectedVersion: post.version,
        mergeDraft: false,
        draftId: '00000000-0000-4000-8000-000000000000',
        expectedDraftVersion: 1,
      }),
      409,
    );
    const noDraft = await rejected(
      await unpublishOf(ADMIN_LIST_IDS.published, { expectedVersion: 3, mergeDraft: false }),
      400,
    );

    expect(replaced.code).toBe('DRAFT_REPLACED');
    expect(noDraft.code).toBe('VALIDATION_FAILED');
  });

  it('작업본 없는 행은 { expectedVersion }만으로 200(기존 동작)', async () => {
    const res = await unpublishOf(ADMIN_LIST_IDS.published, { expectedVersion: 3 });

    expect(res.status).toBe(200);
  });
});
