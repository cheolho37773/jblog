import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { withAccess } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import {
  ADMIN_MENUS_PATH,
  adminMenuPath,
  allActive,
  clearMenus,
  deleteMenu,
  insertMenu,
  MENU_KEYS,
  PUBLIC_MENUS_PATH,
  SITE_MENU_CHANGED_EVENT,
  SITE_MENU_KEYS_SORTED,
  type SiteMenuBody,
  storedMenu,
  withInactive,
} from './fixtures/site-menus';

// M3-19·M3-19b 규약 3~9: 공개 메뉴 조회·관리자 토글 (백엔드 §3.2·§4.2·§5.1-c·§5.7). 실제 PostgreSQL.
// 결과는 응답과 DB(원시 SQL)로, 캐시 이벤트는 revalidate_events(outbox)로 확인한다.
// resetDatabase 가 site_menus 도 비우므로 각 테스트는 "행 없음"에서 시작한다(규약 3: 행 없음 = 활성).

const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CACHE_CONTROL_PUBLIC = 'public, max-age=60, stale-while-revalidate=300';

describe('공개 메뉴 조회·토글 (실제 PostgreSQL)', () => {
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

  const publicList = () => request(h.app.getHttpServer()).get(PUBLIC_MENUS_PATH);
  const adminList = () => h.get(ADMIN_MENUS_PATH);
  const toggle = (key: string, body: Record<string, unknown>) => h.patch(adminMenuPath(key), body);

  async function expectNotFound(response: request.Response, key: string) {
    expect(response.status).toBe(NOT_FOUND);
    expectErrorShape(response.body, {
      statusCode: NOT_FOUND,
      code: 'SITE_MENU_NOT_FOUND',
      path: adminMenuPath(key),
    });
  }

  async function expectValidationFailed(response: request.Response, key: string) {
    expect(response.status).toBe(BAD_REQUEST);
    expectErrorShape(response.body, {
      statusCode: BAD_REQUEST,
      code: 'VALIDATION_FAILED',
      path: adminMenuPath(key),
    });
  }

  describe('조회 (규약 3~5)', () => {
    it('표가 비어 있어도 공개 조회는 5개 모두 활성으로 HOME·BLOG·PROJECTS·ABOUT·CONTACT 순서다(HOME 행이 없어도 활성)', async () => {
      const response = await publicList();

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(allActive());
    });

    it('항목은 key·isActive 두 필드뿐이고 HOME 이 맨 앞인 5개다', async () => {
      const response = await publicList();

      const items = response.body as SiteMenuBody[];
      expect(items).toHaveLength(MENU_KEYS.length);
      for (const item of items) expect(Object.keys(item).sort()).toEqual(SITE_MENU_KEYS_SORTED);
      expect(items).toHaveLength(5);
      expect(items[0]?.key).toBe('HOME');
    });

    it('공개 조회는 로그인 없이 되고 Cache-Control 이 다른 공개 목록과 같다', async () => {
      const response = await publicList();

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
    });

    it('일부 행만 있으면 있는 행은 그 값, 없는 key 는 활성이다(순서는 고정)', async () => {
      await insertMenu(h.prisma, 'ABOUT', false);
      await insertMenu(h.prisma, 'BLOG', true);

      const response = await publicList();

      expect(response.body).toEqual(withInactive('ABOUT'));
    });

    it('행이 모두 비활성이어도 그대로 반영한다', async () => {
      for (const key of MENU_KEYS) await insertMenu(h.prisma, key, false);

      const response = await publicList();

      expect(response.body).toEqual(withInactive(...MENU_KEYS));
    });

    it('DB 에 거꾸로 넣어도 응답 순서는 고정이다', async () => {
      for (const key of [...MENU_KEYS].reverse()) await insertMenu(h.prisma, key, true);

      const response = await publicList();

      expect((response.body as SiteMenuBody[]).map((item) => item.key)).toEqual([...MENU_KEYS]);
    });

    it('관리자 조회는 공개와 같은 형식·순서이고 행 없음은 활성이다', async () => {
      await insertMenu(h.prisma, 'PROJECTS', false);

      const response = await adminList();

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(withInactive('PROJECTS'));
    });

    it('관리자 조회는 쿠키가 없으면 401 이다', async () => {
      const response = await h.anonymous().get(ADMIN_MENUS_PATH);

      expect(response.status).toBe(UNAUTHORIZED);
      expectErrorShape(response.body, {
        statusCode: UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        path: ADMIN_MENUS_PATH,
      });
    });

    it('공개 경로에는 관리자 쓰기 경로가 없다(PATCH /api/site-menus/BLOG 는 열리지 않는다)', async () => {
      const response = await request(h.app.getHttpServer())
        .patch(`${PUBLIC_MENUS_PATH}/BLOG`)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ isActive: false });

      expect(response.status).toBe(NOT_FOUND);
      expect(await storedMenu(h.prisma, 'BLOG')).toBeNull();
    });
  });

  describe('토글 PATCH /api/admin/site-menus/:key (규약 6·8)', () => {
    it('끄면 200 바뀐 항목을 돌려주고 DB·공개 조회에 반영하며 이벤트가 한 건이다', async () => {
      await insertMenu(h.prisma, 'BLOG', true);

      const response = await toggle('BLOG', { isActive: false });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'BLOG', isActive: false });
      expect(await storedMenu(h.prisma, 'BLOG')).toBe(false);
      expect((await publicList()).body).toEqual(withInactive('BLOG'));
      expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
    });

    it('다시 켜면 200, DB·공개 조회에 반영하고 이벤트가 한 건 더 생긴다', async () => {
      await insertMenu(h.prisma, 'CONTACT', false);

      const response = await toggle('CONTACT', { isActive: true });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'CONTACT', isActive: true });
      expect(await storedMenu(h.prisma, 'CONTACT')).toBe(true);
      expect((await publicList()).body).toEqual(allActive());
      expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
    });

    it('끄고 켜면 이벤트가 두 건이고 모두 site-menus 태그·site_menu_changed 이유다', async () => {
      await toggle('ABOUT', { isActive: false });
      await toggle('ABOUT', { isActive: true });

      expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT, SITE_MENU_CHANGED_EVENT]);
    });

    it('행이 없던 key 를 끄면 행을 만들고(upsert) 이벤트가 한 건이다', async () => {
      expect(await storedMenu(h.prisma, 'PROJECTS')).toBeNull();

      const response = await toggle('PROJECTS', { isActive: false });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'PROJECTS', isActive: false });
      expect(await storedMenu(h.prisma, 'PROJECTS')).toBe(false);
      expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
    });

    it('한 key 를 바꿔도 다른 key 는 그대로다', async () => {
      await insertMenu(h.prisma, 'BLOG', true);
      await insertMenu(h.prisma, 'ABOUT', false);

      await toggle('BLOG', { isActive: false });

      expect(await storedMenu(h.prisma, 'ABOUT')).toBe(false);
      expect((await adminList()).body).toEqual(withInactive('BLOG', 'ABOUT'));
    });

    it('같은 값으로 PATCH 하면 200 현재 항목이고 이벤트가 없다', async () => {
      await insertMenu(h.prisma, 'BLOG', false);

      const response = await toggle('BLOG', { isActive: false });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'BLOG', isActive: false });
      expect(await storedMenu(h.prisma, 'BLOG')).toBe(false);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('행이 없어 활성으로 보던 key 를 true 로 PATCH 하는 것도 같은 값이라 이벤트가 없다', async () => {
      const response = await toggle('CONTACT', { isActive: true });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'CONTACT', isActive: true });
      expect(await eventsOf(h.prisma)).toEqual([]);
      expect((await publicList()).body).toEqual(allActive());
    });

    it('여섯 번째 key 를 만들지 않는다: 토글 뒤에도 행은 최대 5개다', async () => {
      for (const key of MENU_KEYS) await toggle(key, { isActive: false });

      const rows = await h.prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total FROM site_menus`;
      expect(rows[0]?.total).toBe(MENU_KEYS.length);
    });
  });

  describe('HOME 토글 (M3-19b 규약 3·4)', () => {
    it('HOME 행이 없어도 공개·관리자 조회에서 HOME 이 맨 앞이고 활성이다', async () => {
      await insertMenu(h.prisma, 'BLOG', false);

      for (const response of [await publicList(), await adminList()]) {
        const items = response.body as SiteMenuBody[];
        expect(items.map((item) => item.key)).toEqual([...MENU_KEYS]);
        expect(items[0]).toEqual({ key: 'HOME', isActive: true });
        expect(items).toEqual(withInactive('BLOG'));
      }
    });

    it('HOME 을 끄면 200·DB·공개/관리자 조회에 반영하고 이벤트가 한 건이다(행은 upsert)', async () => {
      expect(await storedMenu(h.prisma, 'HOME')).toBeNull();

      const response = await toggle('HOME', { isActive: false });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'HOME', isActive: false });
      expect(await storedMenu(h.prisma, 'HOME')).toBe(false);
      expect((await publicList()).body).toEqual(withInactive('HOME'));
      expect((await adminList()).body).toEqual(withInactive('HOME'));
      expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
    });

    it('HOME 을 끈 뒤에도 공개 조회의 Cache-Control 은 그대로다', async () => {
      await toggle('HOME', { isActive: false });

      const response = await publicList();

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
    });

    it('HOME 을 다시 켜면 반영하고 이벤트가 한 건 더 생긴다', async () => {
      await insertMenu(h.prisma, 'HOME', false);

      const response = await toggle('HOME', { isActive: true });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'HOME', isActive: true });
      expect(await storedMenu(h.prisma, 'HOME')).toBe(true);
      expect((await publicList()).body).toEqual(allActive());
      expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
    });

    it('HOME 을 같은 값으로 PATCH 하면 200 이고 이벤트가 없다(행 없음 + true 포함)', async () => {
      const missingRowTrue = await toggle('HOME', { isActive: true });
      await insertMenu(h.prisma, 'HOME', false);
      const sameFalse = await toggle('HOME', { isActive: false });

      expect(missingRowTrue.body).toEqual({ key: 'HOME', isActive: true });
      expect(sameFalse.body).toEqual({ key: 'HOME', isActive: false });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('HOME 을 꺼도 다른 key 는 그대로다', async () => {
      await insertMenu(h.prisma, 'ABOUT', false);

      await toggle('HOME', { isActive: false });

      expect(await storedMenu(h.prisma, 'ABOUT')).toBe(false);
      expect((await adminList()).body).toEqual(withInactive('HOME', 'ABOUT'));
    });

    it.each([
      ['isActive 가 문자열 "false"', { isActive: 'false' }],
      ['isActive 가 숫자 0', { isActive: 0 }],
      ['isActive 가 빠짐', {}],
    ])('HOME 도 %s 이면 400 VALIDATION_FAILED 이고 바꾸지 않는다', async (_name, body) => {
      const response = await toggle('HOME', body);

      await expectValidationFailed(response, 'HOME');
      expect(await storedMenu(h.prisma, 'HOME')).toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('HOME 토글도 쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 바꾸지 않는다', async () => {
      const anonymous = await h
        .anonymous()
        .patch(adminMenuPath('HOME'))
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ isActive: false });
      const noCsrf = await withAccess(
        request(h.app.getHttpServer()).patch(adminMenuPath('HOME')),
        h.admin.access,
      ).send({ isActive: false });

      expect(anonymous.status).toBe(UNAUTHORIZED);
      expect(noCsrf.status).toBe(FORBIDDEN);
      expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
      expect(await storedMenu(h.prisma, 'HOME')).toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });

  describe('거부 (규약 6·7)', () => {
    it.each(['home', 'Home', 'HOMEPAGE', 'blog', 'Blog', 'UNKNOWN'])(
      'key %s 는 404 SITE_MENU_NOT_FOUND 이고 아무것도 만들지 않는다',
      async (key) => {
        const response = await toggle(key, { isActive: false });

        await expectNotFound(response, key);
        expect(await h.prisma.$queryRaw`SELECT 1 FROM site_menus`).toEqual([]);
        expect(await eventsOf(h.prisma)).toEqual([]);
      },
    );

    it.each([
      ['빈 본문', {}],
      ['isActive 가 문자열 "true"', { isActive: 'true' }],
      ['isActive 가 숫자 1', { isActive: 1 }],
    ])('없는 key 는 본문 검사보다 먼저 404 다 (%s)', async (_name, body) => {
      const response = await toggle('home', body);

      await expectNotFound(response, 'home');
    });

    it.each([
      ['isActive 가 빠짐', {}],
      ['isActive 가 null', { isActive: null }],
      ['isActive 가 문자열 "true"', { isActive: 'true' }],
      ['isActive 가 문자열 "false"', { isActive: 'false' }],
      ['isActive 가 숫자 1', { isActive: 1 }],
      ['isActive 가 숫자 0', { isActive: 0 }],
    ])('올바른 key 라도 %s 이면 400 VALIDATION_FAILED 이고 바꾸지 않는다', async (_name, body) => {
      await insertMenu(h.prisma, 'BLOG', true);

      const response = await toggle('BLOG', body);

      await expectValidationFailed(response, 'BLOG');
      expect(await storedMenu(h.prisma, 'BLOG')).toBe(true);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 바꾸지 않는다', async () => {
      await insertMenu(h.prisma, 'BLOG', true);

      const anonymous = await h
        .anonymous()
        .patch(adminMenuPath('BLOG'))
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ isActive: false });
      const noCsrf = await withAccess(
        request(h.app.getHttpServer()).patch(adminMenuPath('BLOG')),
        h.admin.access,
      ).send({ isActive: false });

      expect(anonymous.status).toBe(UNAUTHORIZED);
      expect(noCsrf.status).toBe(FORBIDDEN);
      expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
      expect(await storedMenu(h.prisma, 'BLOG')).toBe(true);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });

  describe('손으로 지운 행 (규약 3)', () => {
    it('행을 지워도 공개 메뉴는 사라지지 않고 활성으로 보인다', async () => {
      await insertMenu(h.prisma, 'ABOUT', false);
      await deleteMenu(h.prisma, 'ABOUT');
      await clearMenus(h.prisma);

      expect((await publicList()).body).toEqual(allActive());
    });
  });
});
