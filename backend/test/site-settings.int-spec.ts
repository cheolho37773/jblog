import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { withAccess } from './fixtures/auth-session';
import { expectErrorShape } from './fixtures/error-body';
import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import {
  ADMIN_SETTINGS_PATH,
  ALL_SECTIONS_OFF,
  DEFAULT_PUBLIC_THEME,
  HOME_SECTION_FIELDS,
  insertSettings,
  insertSettingsWithSections,
  PUBLIC_SETTINGS_PATH,
  PUBLIC_THEMES,
  SITE_SETTINGS_CHANGED_EVENT,
  SITE_SETTINGS_KEYS_SORTED,
  SITE_SETTINGS_ROW_ID,
  settingsBody,
  settingsRowCount,
  storedSections,
  storedTheme,
  storedUpdatedAt,
} from './fixtures/site-settings';

// M4-T2 규약 3~7: 사이트 설정 조회·저장 (백엔드 §3·§4.2·§5.1-d·§5.7). 실제 PostgreSQL.
// 결과는 응답과 DB(원시 SQL)로, 캐시 이벤트는 revalidate_events(outbox)로 확인한다.
// resetDatabase 가 site_settings 도 비우므로 각 테스트는 "행 없음"에서 시작한다(규약 3: 행 없음 = SYSTEM).

const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CACHE_CONTROL_PUBLIC = 'public, max-age=60, stale-while-revalidate=300';

describe('사이트 설정 조회·저장 (실제 PostgreSQL)', () => {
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

  const publicGet = () => request(h.app.getHttpServer()).get(PUBLIC_SETTINGS_PATH);
  const adminGet = () => h.get(ADMIN_SETTINGS_PATH);
  const save = (body: Record<string, unknown>) => h.patch(ADMIN_SETTINGS_PATH, body);

  describe('조회 (규약 3~5)', () => {
    it('행이 없으면 공개 조회는 SYSTEM 이다', async () => {
      const response = await publicGet();

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody(DEFAULT_PUBLIC_THEME));
    });

    it('응답은 publicTheme 과 섹션 스위치 셋, 네 필드뿐이다(id·updatedAt 노출 없음)', async () => {
      await insertSettings(h.prisma, 'DARK');

      for (const response of [await publicGet(), await adminGet()]) {
        expect(Object.keys(response.body as object).sort()).toEqual(SITE_SETTINGS_KEYS_SORTED);
      }
    });

    it('공개 조회는 로그인 없이 되고 Cache-Control 이 다른 공개 조회와 같다', async () => {
      const response = await publicGet();

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
    });

    it.each(PUBLIC_THEMES)('행의 값 %s 를 공개·관리자 조회가 그대로 돌려준다', async (theme) => {
      await insertSettings(h.prisma, theme);

      expect((await publicGet()).body).toEqual(settingsBody(theme));
      const admin = await adminGet();
      expect(admin.status).toBe(OK);
      expect(admin.body).toEqual(settingsBody(theme));
    });

    it('관리자 조회도 행이 없으면 SYSTEM 이다', async () => {
      const response = await adminGet();

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody('SYSTEM'));
    });

    it('관리자 조회는 쿠키가 없으면 401 이다', async () => {
      const response = await h.anonymous().get(ADMIN_SETTINGS_PATH);

      expect(response.status).toBe(UNAUTHORIZED);
      expectErrorShape(response.body, {
        statusCode: UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        path: ADMIN_SETTINGS_PATH,
      });
    });

    it('공개 경로에는 쓰기가 없다(PATCH /api/site-settings 는 404 이고 아무것도 만들지 않는다)', async () => {
      const response = await request(h.app.getHttpServer())
        .patch(PUBLIC_SETTINGS_PATH)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ publicTheme: 'DARK' });

      expect(response.status).toBe(NOT_FOUND);
      expect(await storedTheme(h.prisma)).toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });

  describe('저장 PATCH /api/admin/site-settings (규약 6·7)', () => {
    it.each(['LIGHT', 'DARK'] as const)(
      '행이 없던 상태에서 %s 를 저장하면 200, 행을 만들고(upsert, id=1) 공개 조회에 반영하며 이벤트가 한 건이다',
      async (theme) => {
        expect(await storedTheme(h.prisma)).toBeNull();

        const response = await save({ publicTheme: theme });

        expect(response.status).toBe(OK);
        expect(response.body).toEqual(settingsBody(theme));
        expect(await storedTheme(h.prisma)).toBe(theme);
        expect(await settingsRowCount(h.prisma)).toBe(1);
        expect((await publicGet()).body).toEqual(settingsBody(theme));
        expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
      },
    );

    it.each([
      ['LIGHT', 'DARK'],
      ['DARK', 'SYSTEM'],
      ['SYSTEM', 'LIGHT'],
    ] as const)(
      '%s 에서 %s 로 바꾸면 200, DB·공개 조회에 반영하고 이벤트가 한 건이다',
      async (from, to) => {
        await insertSettings(h.prisma, from);

        const response = await save({ publicTheme: to });

        expect(response.status).toBe(OK);
        expect(response.body).toEqual(settingsBody(to));
        expect(await storedTheme(h.prisma)).toBe(to);
        expect(await settingsRowCount(h.prisma)).toBe(1);
        expect((await publicGet()).body).toEqual(settingsBody(to));
        expect((await adminGet()).body).toEqual(settingsBody(to));
        expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
      },
    );

    it('행이 없던 상태에서 DB 의 행은 id = 1 하나뿐이다', async () => {
      await save({ publicTheme: 'DARK' });

      const rows = await h.prisma.$queryRaw<{ id: number }[]>`SELECT id FROM site_settings`;
      expect(rows).toEqual([{ id: SITE_SETTINGS_ROW_ID }]);
    });

    it('여러 번 바꿔도 행은 하나이고 이벤트는 바뀐 횟수만큼이며 모두 site-settings 태그·site_settings_changed 이유다', async () => {
      await save({ publicTheme: 'DARK' });
      await save({ publicTheme: 'LIGHT' });
      await save({ publicTheme: 'SYSTEM' });

      expect(await settingsRowCount(h.prisma)).toBe(1);
      expect(await eventsOf(h.prisma)).toEqual(Array(3).fill(SITE_SETTINGS_CHANGED_EVENT));
    });

    it.each(PUBLIC_THEMES)(
      '같은 값 %s 로 저장하면 200 현재 값이고 이벤트가 없다',
      async (theme) => {
        await insertSettings(h.prisma, theme);

        const response = await save({ publicTheme: theme });

        expect(response.status).toBe(OK);
        expect(response.body).toEqual(settingsBody(theme));
        expect(await storedTheme(h.prisma)).toBe(theme);
        expect(await eventsOf(h.prisma)).toEqual([]);
      },
    );

    it('행이 없어 SYSTEM 으로 보던 상태에서 SYSTEM 을 저장하는 것도 같은 값이라 이벤트가 없다', async () => {
      const response = await save({ publicTheme: 'SYSTEM' });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody('SYSTEM'));
      expect(await eventsOf(h.prisma)).toEqual([]);
      expect((await publicGet()).body).toEqual(settingsBody('SYSTEM'));
    });
  });

  describe('거부 (규약 6)', () => {
    async function expectValidationFailed(response: request.Response) {
      expect(response.status).toBe(BAD_REQUEST);
      expectErrorShape(response.body, {
        statusCode: BAD_REQUEST,
        code: 'VALIDATION_FAILED',
        path: ADMIN_SETTINGS_PATH,
      });
    }

    it.each([
      ['필드를 하나도 보내지 않음({})', {}],
      ['publicTheme 가 null', { publicTheme: null }],
      ['소문자 light', { publicTheme: 'light' }],
      ['소문자 dark', { publicTheme: 'dark' }],
      ['섞인 대소문자 Dark', { publicTheme: 'Dark' }],
      ['없는 값 AUTO', { publicTheme: 'AUTO' }],
      ['빈 문자열', { publicTheme: '' }],
      ['숫자 1', { publicTheme: 1 }],
      ['숫자 0', { publicTheme: 0 }],
      ['불리언 true', { publicTheme: true }],
      ['불리언 false', { publicTheme: false }],
    ])('%s 이면 400 VALIDATION_FAILED 이고 DB·이벤트가 그대로다', async (_name, body) => {
      await insertSettings(h.prisma, 'DARK');

      const response = await save(body);

      await expectValidationFailed(response);
      expect(await storedTheme(h.prisma)).toBe('DARK');
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('행이 없을 때 잘못된 값은 행을 만들지 않는다', async () => {
      const response = await save({ publicTheme: 'AUTO' });

      await expectValidationFailed(response);
      expect(await storedTheme(h.prisma)).toBeNull();
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 바꾸지 않는다', async () => {
      await insertSettings(h.prisma, 'LIGHT');

      const anonymous = await h
        .anonymous()
        .patch(ADMIN_SETTINGS_PATH)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ publicTheme: 'DARK' });
      const noCsrf = await withAccess(
        request(h.app.getHttpServer()).patch(ADMIN_SETTINGS_PATH),
        h.admin.access,
      ).send({ publicTheme: 'DARK' });

      expect(anonymous.status).toBe(UNAUTHORIZED);
      expect(noCsrf.status).toBe(FORBIDDEN);
      expect(noCsrf.body.code).toBe('CSRF_REQUIRED');
      expect(await storedTheme(h.prisma)).toBe('LIGHT');
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });

  describe('손으로 지운 행 (규약 3)', () => {
    it('행을 지워도 공개 조회는 SYSTEM 으로 돌아간다', async () => {
      await insertSettings(h.prisma, 'DARK');
      await h.prisma.$executeRaw`DELETE FROM site_settings`;

      expect((await publicGet()).body).toEqual(settingsBody('SYSTEM'));
    });
  });

  describe('다른 id 의 행과 저장 응답 (규약 3·4·6, 독립 검증 보강)', () => {
    const insertOtherRow = (theme: string) =>
      h.prisma.$executeRaw`
        INSERT INTO site_settings (id, public_theme, updated_at)
        VALUES (2, ${theme}::public_theme, now())`;

    it('id = 1 이 아닌 행은 읽지 않는다(행 1 없음 = SYSTEM)', async () => {
      await insertOtherRow('DARK');

      expect((await publicGet()).body).toEqual(settingsBody('SYSTEM'));
      expect((await adminGet()).body).toEqual(settingsBody('SYSTEM'));
    });

    it('id = 1 이 아닌 행은 쓰지 않는다(저장은 id = 1 행만 만들고 다른 행은 그대로다)', async () => {
      await insertOtherRow('DARK');

      const response = await save({ publicTheme: 'LIGHT' });

      expect(response.status).toBe(OK);
      expect(await storedTheme(h.prisma)).toBe('LIGHT');
      const others = await h.prisma.$queryRaw<{ public_theme: string }[]>`
        SELECT public_theme::text AS public_theme FROM site_settings WHERE id = 2`;
      expect(others).toEqual([{ public_theme: 'DARK' }]);
    });

    it('저장 응답도 네 필드뿐이다(id·updatedAt 노출 없음)', async () => {
      const response = await save({ publicTheme: 'DARK' });

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body as object).sort()).toEqual(SITE_SETTINGS_KEYS_SORTED);
    });
  });

  describe('Home 섹션 표시 설정 (M4-05a 규약 1~4)', () => {
    it('행이 없으면 공개·관리자 조회 모두 SYSTEM 이고 세 스위치가 꺼져 있다(규약 1)', async () => {
      expect((await publicGet()).body).toEqual({ publicTheme: 'SYSTEM', ...ALL_SECTIONS_OFF });
      expect((await adminGet()).body).toEqual({ publicTheme: 'SYSTEM', ...ALL_SECTIONS_OFF });
    });

    it('행에 저장된 스위치 값을 공개·관리자 조회가 그대로 돌려준다', async () => {
      await insertSettingsWithSections(h.prisma, 'LIGHT', {
        showHomeProfile: true,
        showHomeProjects: true,
      });
      const expected = settingsBody('LIGHT', { showHomeProfile: true, showHomeProjects: true });

      expect((await publicGet()).body).toEqual(expected);
      expect((await adminGet()).body).toEqual(expected);
    });

    it('테마만 저장하는 기존 요청은 그대로 동작하고 스위치는 건드리지 않는다(규약 6)', async () => {
      await insertSettingsWithSections(h.prisma, 'SYSTEM', { showHomeTechStacks: true });

      const response = await save({ publicTheme: 'DARK' });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody('DARK', { showHomeTechStacks: true }));
      expect(await storedSections(h.prisma)).toEqual({
        ...ALL_SECTIONS_OFF,
        showHomeTechStacks: true,
      });
      expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
    });

    it.each(HOME_SECTION_FIELDS)(
      '행이 없을 때 %s 만 true 로 보내면 행을 만들고 나머지는 초기값이며 이벤트가 한 건이다(규약 2)',
      async (field) => {
        const response = await save({ [field]: true });

        expect(response.status).toBe(OK);
        expect(response.body).toEqual(settingsBody('SYSTEM', { [field]: true }));
        expect(await storedTheme(h.prisma)).toBe('SYSTEM');
        expect(await storedSections(h.prisma)).toEqual({ ...ALL_SECTIONS_OFF, [field]: true });
        expect(await settingsRowCount(h.prisma)).toBe(1);
        expect((await publicGet()).body).toEqual(settingsBody('SYSTEM', { [field]: true }));
        expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
      },
    );

    it.each(HOME_SECTION_FIELDS)(
      '%s 만 보내면 그 필드만 바뀌고 테마와 다른 스위치는 그대로다(켜기·끄기)',
      async (field) => {
        await insertSettingsWithSections(h.prisma, 'DARK', {
          showHomeProfile: true,
          showHomeTechStacks: true,
          showHomeProjects: true,
        });

        const off = await save({ [field]: false });

        const others = {
          showHomeProfile: true,
          showHomeTechStacks: true,
          showHomeProjects: true,
          [field]: false,
        };
        expect(off.status).toBe(OK);
        expect(off.body).toEqual(settingsBody('DARK', others));
        expect(await storedSections(h.prisma)).toEqual(others);
        expect(await storedTheme(h.prisma)).toBe('DARK');

        const on = await save({ [field]: true });

        expect(on.body).toEqual(settingsBody('DARK', { ...others, [field]: true }));
        expect(await eventsOf(h.prisma)).toEqual(Array(2).fill(SITE_SETTINGS_CHANGED_EVENT));
      },
    );

    it('여러 필드를 함께 바꿔도 이벤트는 한 건이고 보내지 않은 필드는 그대로다', async () => {
      await insertSettingsWithSections(h.prisma, 'LIGHT', { showHomeProjects: true });

      const response = await save({
        publicTheme: 'DARK',
        showHomeProfile: true,
        showHomeTechStacks: true,
      });

      const expected = { showHomeProfile: true, showHomeTechStacks: true, showHomeProjects: true };
      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody('DARK', expected));
      expect(await storedSections(h.prisma)).toEqual(expected);
      expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
    });

    it('네 필드를 모두 보내 바꿔도 이벤트는 한 건이다', async () => {
      const response = await save({
        publicTheme: 'LIGHT',
        showHomeProfile: true,
        showHomeTechStacks: true,
        showHomeProjects: true,
      });

      expect(response.status).toBe(OK);
      expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
    });

    it('일부만 실제로 바뀌고 나머지는 같은 값이어도 이벤트는 한 건이다', async () => {
      await insertSettingsWithSections(h.prisma, 'DARK', { showHomeProfile: true });

      const response = await save({
        publicTheme: 'DARK',
        showHomeProfile: true,
        showHomeProjects: true,
      });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(
        settingsBody('DARK', { showHomeProfile: true, showHomeProjects: true }),
      );
      expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
    });

    it('모두 같은 값이면 200 현재 값이고 이벤트·updatedAt 변화가 없다(규약 4)', async () => {
      await insertSettingsWithSections(h.prisma, 'LIGHT', { showHomeProfile: true });
      const before = await storedUpdatedAt(h.prisma);

      const response = await save({
        publicTheme: 'LIGHT',
        showHomeProfile: true,
        showHomeProjects: false,
      });

      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody('LIGHT', { showHomeProfile: true }));
      expect(await eventsOf(h.prisma)).toEqual([]);
      expect(await storedUpdatedAt(h.prisma)).toBe(before);
    });

    it.each(HOME_SECTION_FIELDS)(
      '행이 없을 때 %s 를 초기값 false 로 저장하면 같은 값이라 이벤트가 없다',
      async (field) => {
        const response = await save({ [field]: false });

        expect(response.status).toBe(OK);
        expect(response.body).toEqual(settingsBody('SYSTEM'));
        expect(await eventsOf(h.prisma)).toEqual([]);
      },
    );

    it('같은 값 저장은 updatedAt 을 바꾸지 않는다(스위치만 보낸 경우)', async () => {
      await insertSettingsWithSections(h.prisma, 'SYSTEM', { showHomeTechStacks: true });
      const before = await storedUpdatedAt(h.prisma);

      await save({ showHomeTechStacks: true });

      expect(await storedUpdatedAt(h.prisma)).toBe(before);
    });
  });

  describe('Home 섹션 설정 거부 (M4-05a 규약 3)', () => {
    const rejected: [string, Record<string, unknown>][] = [
      ['필드를 하나도 보내지 않음({})', {}],
      ['showHomeProfile 이 null', { showHomeProfile: null }],
      ['showHomeTechStacks 가 null', { showHomeTechStacks: null }],
      ['showHomeProjects 가 null', { showHomeProjects: null }],
      ['문자열 "true"', { showHomeProfile: 'true' }],
      ['문자열 "false"', { showHomeTechStacks: 'false' }],
      ['숫자 1', { showHomeProjects: 1 }],
      ['숫자 0', { showHomeProfile: 0 }],
      ['배열', { showHomeTechStacks: [true] }],
      ['객체', { showHomeProjects: { value: true } }],
      ['모르는 필드', { showHomeSomething: true }],
      ['모르는 필드와 올바른 필드', { showHomeProfile: true, unknownField: 1 }],
      ['올바른 스위치와 틀린 테마', { showHomeProfile: true, publicTheme: 'AUTO' }],
      ['올바른 테마와 틀린 스위치', { publicTheme: 'DARK', showHomeProfile: 'yes' }],
      ['올바른 필드와 null 스위치', { publicTheme: 'DARK', showHomeProjects: null }],
    ];

    it.each(rejected)(
      '%s 이면 400 VALIDATION_FAILED 이고 DB·이벤트가 그대로다',
      async (_name, body) => {
        await insertSettingsWithSections(h.prisma, 'LIGHT', { showHomeProfile: true });
        const before = await storedUpdatedAt(h.prisma);

        const response = await save(body);

        expect(response.status).toBe(BAD_REQUEST);
        expectErrorShape(response.body, {
          statusCode: BAD_REQUEST,
          code: 'VALIDATION_FAILED',
          path: ADMIN_SETTINGS_PATH,
        });
        expect(await storedTheme(h.prisma)).toBe('LIGHT');
        expect(await storedSections(h.prisma)).toEqual({
          ...ALL_SECTIONS_OFF,
          showHomeProfile: true,
        });
        expect(await storedUpdatedAt(h.prisma)).toBe(before);
        expect(await eventsOf(h.prisma)).toEqual([]);
      },
    );

    it.each(rejected)('행이 없을 때 %s 이면 400 이고 행을 만들지 않는다', async (_name, body) => {
      const response = await save(body);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(await settingsRowCount(h.prisma)).toBe(0);
      expect(await eventsOf(h.prisma)).toEqual([]);
    });

    it('쿠키가 없으면 401, CSRF 헤더가 없으면 403 이고 스위치를 바꾸지 않는다', async () => {
      await insertSettingsWithSections(h.prisma, 'LIGHT', { showHomeProfile: true });

      const anonymous = await h
        .anonymous()
        .patch(ADMIN_SETTINGS_PATH)
        .set(CSRF_HEADER, CSRF_VALUE)
        .send({ showHomeProfile: false });
      const noCsrf = await withAccess(
        request(h.app.getHttpServer()).patch(ADMIN_SETTINGS_PATH),
        h.admin.access,
      ).send({ showHomeProfile: false });

      expect(anonymous.status).toBe(UNAUTHORIZED);
      expect(noCsrf.status).toBe(FORBIDDEN);
      expect(await storedSections(h.prisma)).toEqual({
        ...ALL_SECTIONS_OFF,
        showHomeProfile: true,
      });
      expect(await eventsOf(h.prisma)).toEqual([]);
    });
  });
});
