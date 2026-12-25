import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import { CSRF_HEADER } from './fixtures/auth-http';
import {
  ADMIN_PROFILE_KEYS,
  ADMIN_PROFILE_PATH,
  expectApiError,
  insertProfile,
  PROFILE_CHANGED_EVENT,
  PROFILE_PATH,
  PROFILE_ROW_ID,
  profileBody,
} from './fixtures/portfolio';

// M4-02 동작 규약 F1~F3·O6: 관리자 프로필 조회·저장(전체 교체, 항상 id=1 하나) (백엔드 §4.4·§5.7). 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const ISO_8601_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

describe('관리자 프로필 (실제 PostgreSQL)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  const save = (body: object) => h.put(ADMIN_PROFILE_PATH, body);

  async function storedRows() {
    return h.prisma.profile.findMany({ orderBy: { id: 'asc' } });
  }

  describe('조회 GET /api/admin/profile (F1)', () => {
    it('행이 없으면 404 PROFILE_NOT_FOUND 다', async () => {
      const response = await h.get(ADMIN_PROFILE_PATH);

      expectApiError(response, {
        status: NOT_FOUND,
        code: 'PROFILE_NOT_FOUND',
        path: ADMIN_PROFILE_PATH,
      });
    });

    it('있으면 공개 필드 + updatedAt(ISO 8601 UTC)을 준다', async () => {
      await insertProfile(h.prisma, { avatarUrl: 'https://example.com/me.png' });

      const response = await h.get(ADMIN_PROFILE_PATH);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_PROFILE_KEYS);
      expect(response.body).toMatchObject({
        ...profileBody({ avatarUrl: 'https://example.com/me.png' }),
      });
      expect(response.body.updatedAt).toMatch(ISO_8601_UTC);
    });
  });

  describe('저장 PUT /api/admin/profile (F2·F3)', () => {
    it('행이 없는 첫 저장은 만들고 200 + 저장한 값 + updatedAt 을 준다(행은 id=1 하나)', async () => {
      const body = profileBody({
        avatarUrl: 'https://example.com/me.png',
        resumeUrl: 'https://example.com/cv.pdf',
      });

      const response = await save(body);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(ADMIN_PROFILE_KEYS);
      expect(response.body).toMatchObject(body);
      expect(response.body.updatedAt).toMatch(ISO_8601_UTC);
      const rows = await storedRows();
      expect(rows.map((row) => row.id)).toEqual([PROFILE_ROW_ID]);
      expect(rows[0]).toMatchObject({
        name: body.name,
        email: body.email,
        avatarUrl: body.avatarUrl,
      });
      expect(await eventsOf(h.prisma)).toEqual([PROFILE_CHANGED_EVENT]);
    });

    it('두 번째 저장은 전체를 교체한다(행은 계속 1개, 보내지 않은 옛 값은 남지 않는다)', async () => {
      await insertProfile(h.prisma, {
        avatarUrl: 'https://example.com/old.png',
        resumeUrl: 'https://example.com/old.pdf',
        socialLinks: [{ type: 'github', url: 'https://github.com/old' }],
      });
      const replacement = profileBody({
        name: '김철수',
        title: 'Frontend Developer',
        headline: '새 헤드라인',
        intro: '새 소개',
        bio: '새 자기소개',
        email: 'new@example.com',
        avatarUrl: null,
        resumeUrl: null,
        socialLinks: [],
      });

      const response = await save(replacement);

      expect(response.status).toBe(OK);
      expect(response.body).toMatchObject(replacement);
      const rows = await storedRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: PROFILE_ROW_ID,
        name: '김철수',
        avatarUrl: null,
        resumeUrl: null,
        socialLinks: [],
      });
    });

    it('저장 직후 조회(공개·관리자)가 저장한 값을 그대로 준다', async () => {
      const body = profileBody({ headline: '**강조** 줄1\n줄2', email: 'me@example.com' });
      await save(body);

      const adminView = await h.get(ADMIN_PROFILE_PATH);
      const publicView = await h.anonymous().get(PROFILE_PATH);

      expect(adminView.body).toMatchObject(body);
      expect(publicView.body).toEqual(body);
    });

    it('소셜 링크는 보낸 순서대로, type·url 만 저장한다', async () => {
      const links = [
        { type: 'website', url: 'https://example.com' },
        { type: 'github', url: 'https://github.com/example' },
        { type: 'x', url: 'https://x.com/example' },
        { type: 'linkedin', url: 'https://www.linkedin.com/in/example' },
        { type: 'youtube', url: 'https://www.youtube.com/@example' },
      ];

      const response = await save(profileBody({ socialLinks: links }));

      expect(response.body.socialLinks).toEqual(links);
      expect((await storedRows())[0]?.socialLinks).toEqual(links);
    });

    it('문자열 앞뒤 공백은 제거해 저장한다', async () => {
      const response = await save(profileBody({ name: '  홍길동  ', email: ' dev@example.com ' }));

      expect(response.body).toMatchObject({ name: '홍길동', email: 'dev@example.com' });
      expect((await storedRows())[0]).toMatchObject({ name: '홍길동', email: 'dev@example.com' });
    });

    it('저장할 때마다 이벤트 1건이다: 같은 값을 다시 저장해도 이벤트가 쌓인다(같은 값 비교 없음)', async () => {
      const body = profileBody();

      expect((await save(body)).status).toBe(OK);
      expect((await save(body)).status).toBe(OK);

      expect(await eventsOf(h.prisma)).toEqual([PROFILE_CHANGED_EVENT, PROFILE_CHANGED_EVENT]);
      expect(await storedRows()).toHaveLength(1);
    });

    it('같은 값을 다시 저장해도 updatedAt 은 줄어들지 않는다', async () => {
      const first = await save(profileBody());
      const second = await save(profileBody());

      expect(new Date(second.body.updatedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(first.body.updatedAt).getTime(),
      );
    });
  });

  describe('거부된 요청은 아무것도 바꾸지 않는다 (O6)', () => {
    it('잘못된 본문 400 은 행·이벤트를 바꾸지 않는다', async () => {
      await insertProfile(h.prisma);
      const before = await storedRows();

      const response = await save(profileBody({ email: 'not-an-email' }));

      expectApiError(response, {
        status: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: ADMIN_PROFILE_PATH,
      });
      expect(await storedRows()).toEqual(before);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('비로그인 401, CSRF 없는 PUT 403 은 행·이벤트를 만들지 않는다', async () => {
      const unauth = await h
        .anonymous()
        .put(ADMIN_PROFILE_PATH)
        .set(CSRF_HEADER, 'jblog')
        .send(profileBody());
      const forbidden = await h
        .anonymous()
        .put(ADMIN_PROFILE_PATH)
        .set('Cookie', `jb_at=${h.admin.access}`)
        .send(profileBody());
      const unauthGet = await h.anonymous().get(ADMIN_PROFILE_PATH);

      expectApiError(unauth, {
        status: UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        path: ADMIN_PROFILE_PATH,
      });
      expectApiError(forbidden, {
        status: FORBIDDEN,
        code: 'CSRF_REQUIRED',
        path: ADMIN_PROFILE_PATH,
      });
      expectApiError(unauthGet, {
        status: UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        path: ADMIN_PROFILE_PATH,
      });
      expect(await storedRows()).toEqual([]);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });
});
