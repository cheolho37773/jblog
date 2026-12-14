import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import {
  adminMenuPath,
  insertMenu,
  MENU_KEYS,
  SITE_MENU_CHANGED_EVENT,
  storedMenu,
} from './fixtures/site-menus';

// M3-19 규약 9: 같은 key 에 동시 PATCH — 500 없음, 최종 값 = DB 값, 이벤트 수 = 실제 값이 바뀐 요청 수.
// 실제 병렬 요청으로 검증한다(백엔드 §5.8). 행이 없을 때의 동시 upsert(유일 키 충돌)도 본다.

const OK = 200;
const PARALLEL = 8;

describe('공개 메뉴 동시 토글 (실제 PostgreSQL)', () => {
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

  const toggle = (key: string, isActive: boolean) => h.patch(adminMenuPath(key), { isActive });

  it('행이 없는 key 를 동시에 끄면 모두 200, 행은 하나이고 이벤트는 정확히 한 건이다', async () => {
    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => toggle('BLOG', false)),
    );

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    for (const response of responses)
      expect(response.body).toEqual({ key: 'BLOG', isActive: false });
    expect(await storedMenu(h.prisma, 'BLOG')).toBe(false);
    expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
  });

  it('활성인 key 를 동시에 끄면 이벤트는 정확히 한 건이다', async () => {
    await insertMenu(h.prisma, 'ABOUT', true);

    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => toggle('ABOUT', false)),
    );

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    expect(await storedMenu(h.prisma, 'ABOUT')).toBe(false);
    expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
  });

  it('행이 없는 key 를 동시에 true 로 PATCH 하면 모두 200 이고 이벤트가 없다', async () => {
    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => toggle('CONTACT', true)),
    );

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    expect(await eventsOf(h.prisma)).toEqual([]);
  });

  it('서로 다른 값을 동시에 보내도 500 이 없고, 각 응답은 보낸 값이며, 최종 값은 DB 와 같고 이벤트 수는 값이 바뀐 횟수와 맞다', async () => {
    await insertMenu(h.prisma, 'PROJECTS', true);
    const values = Array.from({ length: PARALLEL }, (_, index) => index % 2 === 0);

    const responses = await Promise.all(values.map((value) => toggle('PROJECTS', value)));

    responses.forEach((response, index) => {
      expect(response.status).toBe(OK);
      expect(response.body).toEqual({ key: 'PROJECTS', isActive: values[index] });
    });
    const finalValue = await storedMenu(h.prisma, 'PROJECTS');
    const events = await eventsOf(h.prisma);
    // 시작이 true 이므로 값이 바뀐 횟수의 홀짝은 "최종 값이 false 인가"와 같다(true→…→false 는 홀수, true 로 끝나면 짝수).
    expect(typeof finalValue).toBe('boolean');
    expect(events.length % 2).toBe(finalValue === false ? 1 : 0);
    expect(events.length).toBeLessThanOrEqual(PARALLEL);
    for (const event of events) expect(event).toEqual(SITE_MENU_CHANGED_EVENT);
    // 시작이 활성이고 false 요청이 있으므로 어떤 커밋 순서여도 한 번은 바뀐다.
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  it('행이 없는 상태에서 서로 다른 값을 동시에 보내도 500 이 없고 행은 하나다', async () => {
    const values = Array.from({ length: PARALLEL }, (_, index) => index % 2 === 0);

    const responses = await Promise.all(values.map((value) => toggle('BLOG', value)));

    for (const response of responses) expect(response.status).toBe(OK);
    const finalValue = await storedMenu(h.prisma, 'BLOG');
    expect(typeof finalValue).toBe('boolean');
    const rows = await h.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM site_menus WHERE "key" = 'BLOG'::site_menu_key`;
    expect(rows[0]?.total).toBe(1);
    // 시작(행 없음)은 활성이므로 위와 같은 홀짝 규칙이다.
    expect((await eventsOf(h.prisma)).length % 2).toBe(finalValue === false ? 1 : 0);
  });

  it('HOME 행이 없을 때 동시에 끄면 모두 200, 행은 하나이고 이벤트는 정확히 한 건이다', async () => {
    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => toggle('HOME', false)),
    );

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    for (const response of responses)
      expect(response.body).toEqual({ key: 'HOME', isActive: false });
    expect(await storedMenu(h.prisma, 'HOME')).toBe(false);
    const rows = await h.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM site_menus WHERE "key" = 'HOME'::site_menu_key`;
    expect(rows[0]?.total).toBe(1);
    expect(await eventsOf(h.prisma)).toEqual([SITE_MENU_CHANGED_EVENT]);
  });

  it('서로 다른 key 를 동시에 끄면 모두 반영되고 이벤트는 key 마다 한 건이다', async () => {
    const responses = await Promise.all(MENU_KEYS.map((key) => toggle(key, false)));

    expect(responses.map((response) => response.status)).toEqual(Array(MENU_KEYS.length).fill(OK));
    for (const key of MENU_KEYS) expect(await storedMenu(h.prisma, key)).toBe(false);
    expect(await eventsOf(h.prisma)).toEqual(Array(MENU_KEYS.length).fill(SITE_MENU_CHANGED_EVENT));
  });
});
