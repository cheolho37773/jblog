import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import {
  ADMIN_SETTINGS_PATH,
  insertSettings,
  PUBLIC_THEMES,
  SITE_SETTINGS_CHANGED_EVENT,
  settingsBody,
  settingsRowCount,
  storedTheme,
} from './fixtures/site-settings';

// M4-T2 규약 8: 동시 PATCH — 500 없음, 행은 최대 1개, 최종 값 = DB 값, 같은 값이면 이벤트 수가 정해진다.
// 실제 병렬 요청으로 검증한다(백엔드 §5.8). 행이 없을 때의 동시 upsert(유일 키 충돌)도 본다.

const OK = 200;
const PARALLEL = 8;

describe('사이트 설정 동시 저장 (실제 PostgreSQL)', () => {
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

  const save = (publicTheme: string) => h.patch(ADMIN_SETTINGS_PATH, { publicTheme });

  it('행이 없는 상태에서 동시에 DARK 를 저장하면 모두 200, 행은 하나이고 이벤트는 정확히 한 건이다', async () => {
    const responses = await Promise.all(Array.from({ length: PARALLEL }, () => save('DARK')));

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    for (const response of responses) expect(response.body).toEqual(settingsBody('DARK'));
    expect(await storedTheme(h.prisma)).toBe('DARK');
    expect(await settingsRowCount(h.prisma)).toBe(1);
    expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
  });

  it('LIGHT 인 상태에서 동시에 DARK 를 저장하면 이벤트는 정확히 한 건이다', async () => {
    await insertSettings(h.prisma, 'LIGHT');

    const responses = await Promise.all(Array.from({ length: PARALLEL }, () => save('DARK')));

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    expect(await storedTheme(h.prisma)).toBe('DARK');
    expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
  });

  it('행이 없는 상태에서 동시에 SYSTEM 을 저장하면 모두 200 이고 이벤트가 없다', async () => {
    const responses = await Promise.all(Array.from({ length: PARALLEL }, () => save('SYSTEM')));

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    for (const response of responses) expect(response.body).toEqual(settingsBody('SYSTEM'));
    expect(await eventsOf(h.prisma)).toEqual([]);
  });

  it('행이 없는 상태에서 서로 다른 값을 동시에 보내도 500 이 없고, 각 응답은 보낸 값이며, 행은 하나이고 최종 값은 DB 값이다', async () => {
    const values = Array.from({ length: PARALLEL }, (_, index) => PUBLIC_THEMES[index % 3]!);

    const responses = await Promise.all(values.map((value) => save(value)));

    responses.forEach((response, index) => {
      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody(values[index]!));
    });
    expect(await settingsRowCount(h.prisma)).toBe(1);
    const finalTheme = await storedTheme(h.prisma);
    expect(PUBLIC_THEMES).toContain(finalTheme);
    const events = await eventsOf(h.prisma);
    // 이벤트 수는 커밋 순서에 따라 달라 고정하지 않는다. 시작이 SYSTEM(행 없음)이므로
    // 최종 값이 SYSTEM 이 아니면 어떤 순서여도 한 번은 바뀐다.
    expect(events.length).toBeLessThanOrEqual(PARALLEL);
    if (finalTheme !== 'SYSTEM') expect(events.length).toBeGreaterThanOrEqual(1);
    for (const event of events) expect(event).toEqual(SITE_SETTINGS_CHANGED_EVENT);
  });

  it('LIGHT 인 상태에서 서로 다른 값을 동시에 보내도 500 이 없고, 각 응답은 보낸 값이며, 최종 값은 DB 값이고 이벤트는 1~8개다', async () => {
    await insertSettings(h.prisma, 'LIGHT');
    const values = Array.from({ length: PARALLEL }, (_, index) => PUBLIC_THEMES[index % 3]!);

    const responses = await Promise.all(values.map((value) => save(value)));

    responses.forEach((response, index) => {
      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody(values[index]!));
    });
    expect(await settingsRowCount(h.prisma)).toBe(1);
    const finalTheme = await storedTheme(h.prisma);
    expect(PUBLIC_THEMES).toContain(finalTheme);
    const events = await eventsOf(h.prisma);
    // 요청에 DARK·SYSTEM 이 있고 시작이 LIGHT 이므로 어떤 커밋 순서여도 한 번은 바뀐다.
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.length).toBeLessThanOrEqual(PARALLEL);
    for (const event of events) expect(event).toEqual(SITE_SETTINGS_CHANGED_EVENT);
  });
});
