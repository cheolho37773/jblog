import { createHarness, eventsOf, type Harness } from './fixtures/admin-posts-app';
import {
  ADMIN_SETTINGS_PATH,
  ALL_SECTIONS_OFF,
  DEFAULT_PUBLIC_THEME,
  HOME_SECTION_FIELDS,
  insertSettingsWithSections,
  PUBLIC_SETTINGS_PATH,
  type PublicTheme,
  insertSettings,
  PUBLIC_THEMES,
  SITE_SETTINGS_CHANGED_EVENT,
  settingsBody,
  settingsRowCount,
  storedSections,
  storedTheme,
} from './fixtures/site-settings';

// M4-T2 규약 8: 동시 PATCH — 500 없음, 행은 최대 1개, 최종 값 = DB 값, 이벤트 수 = 실제 커밋된 값 변경 수.
// 실제 병렬 요청으로 검증한다(백엔드 §5.8). 행이 없을 때의 동시 upsert(유일 키 충돌)도 본다.
// FIX-228: 잠금 대기자가 깨어나는 순서는 보장되지 않으므로 요청 순서로 기대값을 계산하지 않고,
// 테스트 DB 에 둔 트리거 기록(실제 커밋된 변경)에서 기대값을 얻는다.

const OK = 200;
const PARALLEL = 8;
const LOG_TABLE = 'fix228_site_settings_log';
const LOG_FUNCTION = 'fix228_site_settings_log_fn';
const LOG_TRIGGER = 'fix228_site_settings_log_trg';

interface ChangeRow {
  op: string;
  old_theme: PublicTheme | null;
  new_theme: PublicTheme;
}

type Db = Harness['prisma'];

/**
 * site_settings 의 INSERT·UPDATE 가 일어날 때마다 이전 값·새 값을 남기는 기록 장치(테스트 DB 전용).
 * 롤백된 변경은 남지 않는다. 기록 표는 public 스키마에 있어 resetDatabase 의 TRUNCATE 가 비워 준다.
 */
async function installChangeLog(prisma: Db): Promise<void> {
  await dropChangeLog(prisma);
  await prisma.$executeRawUnsafe(
    `CREATE TABLE ${LOG_TABLE} (seq bigserial PRIMARY KEY, op text NOT NULL, old_theme text, new_theme text NOT NULL)`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION ${LOG_FUNCTION}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
       INSERT INTO ${LOG_TABLE} (op, old_theme, new_theme)
       VALUES (TG_OP, CASE WHEN TG_OP = 'UPDATE' THEN OLD.public_theme::text END, NEW.public_theme::text);
       RETURN NEW;
     END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER ${LOG_TRIGGER} AFTER INSERT OR UPDATE ON site_settings FOR EACH ROW EXECUTE FUNCTION ${LOG_FUNCTION}()`,
  );
}

async function dropChangeLog(prisma: Db): Promise<void> {
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${LOG_TRIGGER} ON site_settings`);
  await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${LOG_FUNCTION}()`);
  await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS ${LOG_TABLE}`);
}

const readChangeLog = (prisma: Db) =>
  prisma.$queryRawUnsafe<ChangeRow[]>(
    `SELECT op, old_theme, new_theme FROM ${LOG_TABLE} ORDER BY seq`,
  );

const clearChangeLog = (prisma: Db) => prisma.$executeRawUnsafe(`DELETE FROM ${LOG_TABLE}`);

describe('사이트 설정 동시 저장 (실제 PostgreSQL)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
    await installChangeLog(h.prisma);
  });
  afterAll(async () => {
    // 실패했어도 트리거·기록 표를 남기지 않는다.
    try {
      if (h) await dropChangeLog(h.prisma);
    } finally {
      await h?.close();
    }
  });
  beforeEach(async () => {
    await h.reset();
    await clearChangeLog(h.prisma);
  });

  const save = (publicTheme: string) => h.patch(ADMIN_SETTINGS_PATH, { publicTheme });

  /** 시작 상태를 심고, 그 준비 작업이 남긴 기록은 지운다. */
  async function seedStart(theme: PublicTheme): Promise<void> {
    await insertSettings(h.prisma, theme);
    await clearChangeLog(h.prisma);
  }

  /** 관리자 조회와 공개 조회가 모두 DB 의 최종 값과 같아야 한다. */
  async function expectReadsEqual(theme: PublicTheme): Promise<void> {
    const admin = await h.get(ADMIN_SETTINGS_PATH);
    const publicRead = await h.anonymous().get(PUBLIC_SETTINGS_PATH);
    expect(admin.status).toBe(OK);
    expect(admin.body).toEqual(settingsBody(theme));
    expect(publicRead.status).toBe(OK);
    expect(publicRead.body).toEqual(settingsBody(theme));
  }

  /**
   * 기록(실제 커밋된 변경)에서 기대값을 얻어 정확히 단정하고 최종 값을 돌려준다.
   * startTheme 가 null 이면 행이 없던 상태(조회 기본값 SYSTEM)다.
   */
  async function expectCommittedChangesMatch(startTheme: PublicTheme | null): Promise<PublicTheme> {
    const log = await readChangeLog(h.prisma);
    // 같은 값으로 UPDATE 하지 않는다(규약 7).
    expect(log.filter((row) => row.op === 'UPDATE' && row.old_theme === row.new_theme)).toEqual([]);
    // 기록은 이어진다: 각 변경의 이전 값 = 바로 앞 변경의 새 값(첫 변경은 시작 값).
    let current: PublicTheme = startTheme ?? DEFAULT_PUBLIC_THEME;
    let valueChanges = 0;
    for (const row of log) {
      expect(row.old_theme ?? DEFAULT_PUBLIC_THEME).toBe(current);
      if (row.new_theme !== current) valueChanges += 1;
      current = row.new_theme;
    }
    // 이벤트 수 = 실제 값 변경 수.
    const events = await eventsOf(h.prisma);
    expect(events).toHaveLength(valueChanges);
    for (const event of events) expect(event).toEqual(SITE_SETTINGS_CHANGED_EVENT);
    // 행은 하나, 최종 값 = 마지막 변경의 새 값(변경이 없으면 시작 값). 행이 없던 채 기록도 없으면 행 없음.
    const rowExists = startTheme !== null || log.length > 0;
    expect(await settingsRowCount(h.prisma)).toBe(rowExists ? 1 : 0);
    if (rowExists) expect(await storedTheme(h.prisma)).toBe(current);
    await expectReadsEqual(current);
    return current;
  }

  // 같은 요청 묶음을 한꺼번에 보내면 처리 순서는 매번 달라질 수 있다. 어떤 순서여도 위 단정이 성립해야 한다.
  describe.each([
    { start: 'SYSTEM', values: ['DARK', 'DARK', 'LIGHT', 'SYSTEM', 'SYSTEM', 'LIGHT'] },
    { start: 'LIGHT', values: ['LIGHT', 'DARK', 'SYSTEM', 'SYSTEM', 'DARK', 'LIGHT', 'LIGHT'] },
  ] as { start: PublicTheme; values: PublicTheme[] }[])(
    '동시 저장 (시작 $start, 값 $values)',
    ({ start, values }) => {
      it('이벤트 수는 실제 커밋된 값 변경 수와 같고, 최종 값은 마지막 변경의 새 값이며, 500 이 없다', async () => {
        await seedStart(start);

        const responses = await Promise.all(values.map((value) => save(value)));

        responses.forEach((response, index) => {
          expect(response.status).toBe(OK);
          expect(response.body).toEqual(settingsBody(values[index]!));
        });
        await expectCommittedChangesMatch(start);
      });
    },
  );

  it('행이 없는 상태에서 동시에 DARK 를 저장하면 모두 200, 행은 하나이고 이벤트는 정확히 한 건이다', async () => {
    const responses = await Promise.all(Array.from({ length: PARALLEL }, () => save('DARK')));

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    for (const response of responses) expect(response.body).toEqual(settingsBody('DARK'));
    expect(await expectCommittedChangesMatch(null)).toBe('DARK');
    expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
  });

  it('LIGHT 인 상태에서 동시에 DARK 를 저장하면 이벤트는 정확히 한 건이다', async () => {
    await seedStart('LIGHT');

    const responses = await Promise.all(Array.from({ length: PARALLEL }, () => save('DARK')));

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    expect(await expectCommittedChangesMatch('LIGHT')).toBe('DARK');
    expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
  });

  it('행이 없는 상태에서 동시에 SYSTEM 을 저장하면 모두 200 이고 이벤트가 없다', async () => {
    const responses = await Promise.all(Array.from({ length: PARALLEL }, () => save('SYSTEM')));

    expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
    for (const response of responses) expect(response.body).toEqual(settingsBody('SYSTEM'));
    expect(await expectCommittedChangesMatch(null)).toBe('SYSTEM');
    expect(await eventsOf(h.prisma)).toEqual([]);
  });

  it('행이 없는 상태에서 서로 다른 값을 동시에 보내도 500 이 없고, 각 응답은 보낸 값이며, 행은 하나이고 이벤트 수는 실제 커밋된 값 변경 수와 같다', async () => {
    const values = Array.from({ length: PARALLEL }, (_, index) => PUBLIC_THEMES[index % 3]!);

    const responses = await Promise.all(values.map((value) => save(value)));

    responses.forEach((response, index) => {
      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody(values[index]!));
    });
    await expectCommittedChangesMatch(null);
  });

  it('LIGHT 인 상태에서 서로 다른 값을 동시에 보내도 500 이 없고, 각 응답은 보낸 값이며, 이벤트 수는 실제 커밋된 값 변경 수와 같다', async () => {
    await seedStart('LIGHT');
    const values = Array.from({ length: PARALLEL }, (_, index) => PUBLIC_THEMES[index % 3]!);

    const responses = await Promise.all(values.map((value) => save(value)));

    responses.forEach((response, index) => {
      expect(response.status).toBe(OK);
      expect(response.body).toEqual(settingsBody(values[index]!));
    });
    await expectCommittedChangesMatch('LIGHT');
  });

  // M4-05a 규약 5: 서로 다른 필드를 바꾼 동시 요청은 모두 남는다(마지막 저장이 다른 필드를 되돌리는 갱신 손실이 없다).
  // 필드마다 false → true 로 한 번씩만 바뀌므로 처리 순서와 상관없이 실제 변경 수가 정해진다.
  describe('Home 섹션 스위치 동시 저장 (M4-05a 규약 5)', () => {
    const ROUNDS = 5;
    const saveBody = (body: Record<string, unknown>) => h.patch(ADMIN_SETTINGS_PATH, body);

    it.each([
      ['행이 없는 상태', null],
      ['행이 있는 상태', 'SYSTEM'],
    ] as const)(
      '%s 에서 세 스위치와 테마를 각각 다른 요청으로 동시에 바꾸면 모두 남고 이벤트는 실제 변경 수(4)와 같으며 500 이 없다',
      async (_name, start) => {
        for (let round = 0; round < ROUNDS; round += 1) {
          await h.reset();
          await clearChangeLog(h.prisma);
          if (start) await seedStart(start);

          const responses = await Promise.all([
            ...HOME_SECTION_FIELDS.map((field) => saveBody({ [field]: true })),
            saveBody({ publicTheme: 'DARK' }),
          ]);

          expect(responses.map((response) => response.status)).toEqual(Array(4).fill(OK));
          expect(await storedSections(h.prisma)).toEqual({
            showHomeProfile: true,
            showHomeTechStacks: true,
            showHomeProjects: true,
          });
          expect(await storedTheme(h.prisma)).toBe('DARK');
          expect(await settingsRowCount(h.prisma)).toBe(1);
          const events = await eventsOf(h.prisma);
          expect(events).toHaveLength(4);
          for (const event of events) expect(event).toEqual(SITE_SETTINGS_CHANGED_EVENT);
          const admin = await h.get(ADMIN_SETTINGS_PATH);
          expect(admin.body).toEqual(
            settingsBody('DARK', {
              showHomeProfile: true,
              showHomeTechStacks: true,
              showHomeProjects: true,
            }),
          );
        }
      },
    );

    it('같은 스위치를 동시에 켜면 모두 200 이고 이벤트는 한 건이다', async () => {
      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, () => saveBody({ showHomeProfile: true })),
      );

      expect(responses.map((response) => response.status)).toEqual(Array(PARALLEL).fill(OK));
      expect(await storedSections(h.prisma)).toEqual({
        ...ALL_SECTIONS_OFF,
        showHomeProfile: true,
      });
      expect(await eventsOf(h.prisma)).toEqual([SITE_SETTINGS_CHANGED_EVENT]);
    });

    it('이미 켜진 서로 다른 스위치를 동시에 끄면 모두 꺼지고 이벤트는 3건이다', async () => {
      await insertSettingsWithSections(h.prisma, 'LIGHT', {
        showHomeProfile: true,
        showHomeTechStacks: true,
        showHomeProjects: true,
      });
      await clearChangeLog(h.prisma);

      const responses = await Promise.all(
        HOME_SECTION_FIELDS.map((field) => saveBody({ [field]: false })),
      );

      expect(responses.map((response) => response.status)).toEqual([OK, OK, OK]);
      expect(await storedSections(h.prisma)).toEqual(ALL_SECTIONS_OFF);
      expect(await storedTheme(h.prisma)).toBe('LIGHT');
      expect(await eventsOf(h.prisma)).toHaveLength(3);
    });

    it('테마만 보내는 요청과 스위치만 보내는 요청이 겹쳐도 서로를 되돌리지 않는다', async () => {
      await seedStart('LIGHT');

      const responses = await Promise.all([
        saveBody({ publicTheme: 'DARK' }),
        saveBody({ showHomeProjects: true }),
      ]);

      expect(responses.map((response) => response.status)).toEqual([OK, OK]);
      expect(await storedTheme(h.prisma)).toBe('DARK');
      expect(await storedSections(h.prisma)).toEqual({
        ...ALL_SECTIONS_OFF,
        showHomeProjects: true,
      });
      expect(await eventsOf(h.prisma)).toHaveLength(2);
    });
  });
});
