import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import {
  ADMIN_SETTINGS_PATH,
  PUBLIC_SETTINGS_PATH,
  type PublicTheme,
  insertSettings,
  PUBLIC_THEMES,
  SITE_SETTINGS_CHANGED_EVENT,
  settingsBody,
  SITE_SETTINGS_ROW_ID as SETTINGS_ROW_ID,
  settingsRowCount,
  storedTheme,
} from './fixtures/site-settings';

// M4-T2 규약 8: 동시 PATCH — 500 없음, 행은 최대 1개, 최종 값 = DB 값, 같은 값이면 이벤트 수가 정해진다.
// 실제 병렬 요청으로 검증한다(백엔드 §5.8). 행이 없을 때의 동시 upsert(유일 키 충돌)도 본다.

const OK = 200;
const PARALLEL = 8;
// 처리 순서 통제 테스트: 잠금 대기자가 늘어나는 것을 기다리는 제한 시간과 확인 간격.
const WAITER_TIMEOUT_MS = 10_000;
const WAITER_POLL_MS = 20;
const HOLDER_TRANSACTION_TIMEOUT_MS = 60_000;
const ORDERED_TEST_TIMEOUT_MS = 60_000;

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

  /** 관리자 조회와 공개 조회가 모두 DB 의 최종 값과 같아야 한다. */
  async function expectReadsEqual(theme: PublicTheme): Promise<void> {
    const admin = await h.get(ADMIN_SETTINGS_PATH);
    const publicRead = await h.anonymous().get(PUBLIC_SETTINGS_PATH);
    expect(admin.status).toBe(OK);
    expect(admin.body).toEqual(settingsBody(theme));
    expect(publicRead.status).toBe(OK);
    expect(publicRead.body).toEqual(settingsBody(theme));
  }

  /** 테스트 쪽 연결로 설정 행을 잠근다. release() 로 커밋해 잠금을 놓는다. */
  function holdRowLock() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    const done = h.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM site_settings WHERE id = ${SETTINGS_ROW_ID} FOR UPDATE`;
        markLocked();
        await gate;
      },
      { timeout: HOLDER_TRANSACTION_TIMEOUT_MS },
    );
    return { locked, release, done };
  }

  /** 이 DB 에서 행 잠금을 기다리는 연결 수(조회 연결 본인 제외). */
  async function lockWaiterCount(): Promise<number> {
    const rows = await h.prisma.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`;
    return rows[0]?.total ?? 0;
  }

  async function waitForWaiters(expected: number): Promise<void> {
    const deadline = Date.now() + WAITER_TIMEOUT_MS;
    let count = await lockWaiterCount();
    while (count < expected) {
      if (Date.now() > deadline) {
        throw new Error(
          `잠금 대기자가 ${expected}명이 되지 않았다(현재 ${count}명). 요청이 잠금 앞에서 줄을 서지 못했다.`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, WAITER_POLL_MS));
      count = await lockWaiterCount();
    }
  }

  /** 정해진 순서로 요청을 하나씩 잠금 대기열에 세운 뒤 한꺼번에 풀고, 응답들을 돌려준다. */
  async function saveInOrder(order: PublicTheme[]) {
    const holder = holdRowLock();
    await holder.locked;
    // supertest 요청은 then 을 부를 때 전송되므로 즉시 then 으로 보낸다.
    const pending: Promise<Awaited<ReturnType<typeof save>>>[] = [];
    try {
      for (const [index, value] of order.entries()) {
        pending.push(save(value).then((response) => response));
        // 앞 요청이 대기열에 선 것을 확인한 뒤에야 다음 요청을 보낸다.
        await waitForWaiters(index + 1);
      }
    } finally {
      holder.release();
      await holder.done;
    }
    return Promise.all(pending);
  }

  const countTransitions = (start: PublicTheme, order: PublicTheme[]): number =>
    order.reduce(
      (state, value) => ({
        previous: value,
        changes: state.changes + (value === state.previous ? 0 : 1),
      }),
      { previous: start, changes: 0 },
    ).changes;

  // 왜 이 방식이 순서를 정하는가: PostgreSQL 은 같은 행을 기다리는 `FOR UPDATE` 대기자를 도착한 순서대로
  // 깨운다(잠금 대기열은 먼저 온 쪽이 먼저). 테스트가 행을 쥔 채로 요청을 한 건씩 보내고,
  // 앞 요청이 대기열에 선 것(pg_stat_activity 의 Lock 대기 수 증가)을 확인한 뒤 다음 요청을 보내므로
  // 처리 순서 = 보낸 순서다. 이 가정이 깨지면 이 테스트가 먼저 실패한다(이벤트 수·최종 값이 어긋남).
  describe.each([
    { start: 'SYSTEM', order: ['DARK', 'DARK', 'LIGHT', 'SYSTEM', 'SYSTEM', 'LIGHT'] },
    { start: 'LIGHT', order: ['LIGHT', 'DARK', 'SYSTEM', 'SYSTEM', 'DARK', 'LIGHT', 'LIGHT'] },
  ] as { start: PublicTheme; order: PublicTheme[] }[])(
    '처리 순서를 통제한 저장 (시작 $start, 순서 $order)',
    ({ start, order }) => {
      it(
        '이벤트 수는 연속 값 전환 횟수와 정확히 같고, 최종 값은 마지막 요청 값이며, 500 이 없다',
        async () => {
          await insertSettings(h.prisma, start);

          const responses = await saveInOrder(order);

          responses.forEach((response, index) => {
            expect(response.status).toBe(OK);
            expect(response.body).toEqual(settingsBody(order[index]!));
          });
          const last = order[order.length - 1]!;
          expect(await settingsRowCount(h.prisma)).toBe(1);
          expect(await storedTheme(h.prisma)).toBe(last);
          await expectReadsEqual(last);
          const events = await eventsOf(h.prisma);
          expect(events).toHaveLength(countTransitions(start, order));
          for (const event of events) expect(event).toEqual(SITE_SETTINGS_CHANGED_EVENT);
        },
        ORDERED_TEST_TIMEOUT_MS,
      );
    },
  );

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
    await expectReadsEqual(finalTheme!);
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
    await expectReadsEqual(finalTheme!);
    const events = await eventsOf(h.prisma);
    // 요청에 DARK·SYSTEM 이 있고 시작이 LIGHT 이므로 어떤 커밋 순서여도 한 번은 바뀐다.
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.length).toBeLessThanOrEqual(PARALLEL);
    for (const event of events) expect(event).toEqual(SITE_SETTINGS_CHANGED_EVENT);
  });
});
