import { CACHE_CONTROL_NO_STORE, CACHE_CONTROL_PUBLIC } from '../src/common/http/cache-control';
import { createHarness, type Harness } from './fixtures/admin-posts-app';
import {
  EXPERIENCES_PATH,
  expectApiError,
  insertExperience,
  insertProfile,
  insertProjectWith,
  insertTechStack,
  PROFILE_KEYS,
  PROFILE_PATH,
  PUBLIC_EXPERIENCE_KEYS,
  PUBLIC_TECH_STACK_KEYS,
  profileBody,
  TECH_STACKS_PATH,
  withServerTimeZone,
} from './fixtures/portfolio';

// M4-02 동작 규약 P1~P6: 공개 프로필·기술스택·경력 조회 (백엔드 §4.2). 실제 PostgreSQL, 로그인 없이 호출한다.
// 행은 Prisma 로 직접 넣는다(관리자 API 에 기대지 않는다).

const OK = 200;
const NOT_FOUND = 404;

describe('공개 프로필·기술스택·경력 조회 (실제 PostgreSQL)', () => {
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

  const get = (path: string) => h.anonymous().get(path);

  describe('GET /api/profile (P1·P4·P6)', () => {
    it('행이 없으면 404 PROFILE_NOT_FOUND 이고 오류는 no-store 다', async () => {
      const response = await get(PROFILE_PATH);

      expectApiError(response, {
        status: NOT_FOUND,
        code: 'PROFILE_NOT_FOUND',
        path: PROFILE_PATH,
      });
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_NO_STORE);
    });

    it('id=1 행을 공개 필드만(updatedAt 없음) 200 + CACHE_CONTROL_PUBLIC 으로 준다', async () => {
      await insertProfile(h.prisma, {
        avatarUrl: '/uploads/2026/12/a.webp',
        resumeUrl: 'https://example.com/cv.pdf',
        socialLinks: [
          { type: 'github', url: 'https://github.com/example' },
          { type: 'website', url: 'https://example.com' },
        ],
      });

      const response = await get(PROFILE_PATH);

      expect(response.status).toBe(OK);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
      expect(Object.keys(response.body).sort()).toEqual(PROFILE_KEYS);
      expect(response.body).toEqual({
        ...profileBody(),
        avatarUrl: '/uploads/2026/12/a.webp',
        resumeUrl: 'https://example.com/cv.pdf',
        socialLinks: [
          { type: 'github', url: 'https://github.com/example' },
          { type: 'website', url: 'https://example.com' },
        ],
      });
    });

    it('비어 있는 avatarUrl·resumeUrl 은 필드를 빼지 않고 null 로 준다', async () => {
      await insertProfile(h.prisma);

      const response = await get(PROFILE_PATH);

      expect(response.body).toMatchObject({ avatarUrl: null, resumeUrl: null });
      expect(response.body).toHaveProperty('avatarUrl');
      expect(response.body).toHaveProperty('resumeUrl');
    });

    it('로그인한 관리자 쿠키를 보내도 같은 공개 응답이다', async () => {
      await insertProfile(h.prisma);

      const response = await h.get(PROFILE_PATH);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(PROFILE_KEYS);
    });
  });

  describe('GET /api/tech-stacks (P1~P4·P6)', () => {
    it('0개면 200 [] 이다', async () => {
      const response = await get(TECH_STACKS_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
    });

    it('공개 필드(name·slug·iconKey·category)만 주고 id·sortOrder·showOnHome·projectCount 는 없다', async () => {
      await insertTechStack(h.prisma, {
        name: 'TypeScript',
        slug: 'typescript',
        iconKey: 'typescript',
        category: 'Language',
      });
      await insertTechStack(h.prisma, { name: 'Docker', slug: 'docker', iconKey: 'docker' });

      const response = await get(TECH_STACKS_PATH);

      expect(response.status).toBe(OK);
      for (const item of response.body) {
        expect(Object.keys(item).sort()).toEqual(PUBLIC_TECH_STACK_KEYS);
      }
      expect(response.body).toEqual([
        { name: 'TypeScript', slug: 'typescript', iconKey: 'typescript', category: 'Language' },
        { name: 'Docker', slug: 'docker', iconKey: 'docker', category: null },
      ]);
    });

    it('sortOrder, id 순이다(같은 sortOrder 는 id 순)', async () => {
      await insertTechStack(h.prisma, { name: 'C', sortOrder: 2 });
      await insertTechStack(h.prisma, { name: 'A', sortOrder: 0 });
      await insertTechStack(h.prisma, { name: 'B1', sortOrder: 1 });
      await insertTechStack(h.prisma, { name: 'B2', sortOrder: 1 });

      const response = await get(TECH_STACKS_PATH);

      expect(response.body.map((item: { name: string }) => item.name)).toEqual([
        'A',
        'B1',
        'B2',
        'C',
      ]);
    });

    describe('?home=true 만 showOnHome=true 로 거른다(P2)', () => {
      beforeEach(async () => {
        await insertTechStack(h.prisma, { name: 'Shown1', showOnHome: true, sortOrder: 0 });
        await insertTechStack(h.prisma, { name: 'Hidden', showOnHome: false, sortOrder: 1 });
        await insertTechStack(h.prisma, { name: 'Shown2', showOnHome: true, sortOrder: 2 });
      });

      const names = (body: { name: string }[]) => body.map((item) => item.name);

      it('home=true → showOnHome 인 것만, 순서는 그대로', async () => {
        const response = await get(`${TECH_STACKS_PATH}?home=true`);

        expect(response.status).toBe(OK);
        expect(names(response.body)).toEqual(['Shown1', 'Shown2']);
        expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
      });

      it.each([
        'home=false',
        'home=',
        'home=TRUE',
        'home=1',
        'home=yes',
        'home=a&home=b',
        'home=true&home=true',
        'home=true&home=false',
        'home=false&home=true',
      ])('%s 는 400 이 아니라 필터 없음(전부)이다', async (query) => {
        const response = await get(`${TECH_STACKS_PATH}?${query}`);

        expect({ query, status: response.status }).toEqual({ query, status: OK });
        expect(names(response.body)).toEqual(['Shown1', 'Hidden', 'Shown2']);
      });

      it('home 쿼리가 없으면 전부다', async () => {
        const response = await get(TECH_STACKS_PATH);

        expect(names(response.body)).toEqual(['Shown1', 'Hidden', 'Shown2']);
      });
    });

    it('프로젝트에 연결된 기술도 공개 목록에 그대로 나온다(공개 여부와 무관)', async () => {
      const stack = await insertTechStack(h.prisma, { name: 'Linked' });
      await insertProjectWith(h.prisma, [stack.id], { isPublished: false });

      const response = await get(TECH_STACKS_PATH);

      expect(response.body).toHaveLength(1);
    });
  });

  describe('GET /api/experiences (P1·P3·P5·P6)', () => {
    it('0개면 200 [] 이다', async () => {
      const response = await get(EXPERIENCES_PATH);

      expect(response.status).toBe(OK);
      expect(response.body).toEqual([]);
      expect(response.headers['cache-control']).toBe(CACHE_CONTROL_PUBLIC);
    });

    it('공개 필드만(sortOrder 없음) 주고 비운 값은 null 이다', async () => {
      const row = await insertExperience(h.prisma, {
        company: 'Acme',
        role: 'Engineer',
        startedOn: '2022-03-01',
        endedOn: '2023-06-30',
        description: '더미 업무',
      });

      const response = await get(EXPERIENCES_PATH);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body[0]).sort()).toEqual(PUBLIC_EXPERIENCE_KEYS);
      expect(response.body).toEqual([
        {
          id: row.id,
          company: 'Acme',
          role: 'Engineer',
          logoUrl: null,
          startedOn: '2022-03-01',
          endedOn: '2023-06-30',
          description: '더미 업무',
        },
      ]);
    });

    it('진행 중(endedOn 없음)은 endedOn: null 이다(Present)', async () => {
      await insertExperience(h.prisma, { endedOn: null });

      const response = await get(EXPERIENCES_PATH);

      expect(response.body[0]).toHaveProperty('endedOn', null);
    });

    it('sortOrder, startedOn 내림차순, id 순이다', async () => {
      await insertExperience(h.prisma, { company: 'Last', sortOrder: 1, startedOn: '2030-01-01' });
      await insertExperience(h.prisma, {
        company: 'OldSame0',
        sortOrder: 0,
        startedOn: '2020-01-01',
      });
      await insertExperience(h.prisma, {
        company: 'NewSame0',
        sortOrder: 0,
        startedOn: '2023-01-01',
      });
      await insertExperience(h.prisma, { company: 'TieA', sortOrder: 0, startedOn: '2020-01-01' });

      const response = await get(EXPERIENCES_PATH);

      expect(response.body.map((item: { company: string }) => item.company)).toEqual([
        'NewSame0',
        'OldSame0',
        'TieA',
        'Last',
      ]);
    });

    it.each(['2024-01-01', '2024-12-31', '2025-01-01', '2024-02-29'])(
      '날짜 %s 는 서버 시간대(UTC·미국 서부·동아시아)에 상관없이 하루도 밀리지 않는다 (P5)',
      async (date) => {
        await insertExperience(h.prisma, { startedOn: date, endedOn: date });
        for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Seoul', 'Pacific/Kiritimati']) {
          const response = await withServerTimeZone(zone, () => get(EXPERIENCES_PATH));
          expect({
            zone,
            startedOn: response.body[0].startedOn,
            endedOn: response.body[0].endedOn,
          }).toEqual({ zone, startedOn: date, endedOn: date });
        }
      },
    );
  });
});
