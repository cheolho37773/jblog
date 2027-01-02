import {
  type AdminDetail,
  createHarness,
  daysFromNow,
  type Harness,
  type ListBody,
  NOT_EXISTING_ID,
  POSTS_PATH,
  postPath,
  seedDraftOf,
  seedPost,
  seedPublished,
  seedScheduled,
} from './fixtures/admin-posts-app';

// M3-05 규약 3·4: 글 목록(상태 필터·q·정렬·페이지)과 상세. 작업본은 DB 에 직접 넣어 준비한다. 실제 PostgreSQL.

const OK = 200;
const BAD_REQUEST = 400;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const LIST_KEYS = ['items', 'page', 'size', 'totalItems', 'totalPages'];

describe('관리자 글 목록·상세 (실제 PostgreSQL)', () => {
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

  const list = async (query = ''): Promise<ListBody> => {
    const response = await h.get(`${POSTS_PATH}${query}`);
    expect(response.status).toBe(OK);
    return response.body as ListBody;
  };
  const titles = (body: ListBody): string[] => body.items.map((item) => item.title);

  /** 5가지 상태를 한 벌 만든다: DRAFT, PUBLISHED, SCHEDULED, 작업본 있는 PUBLISHED. */
  async function seedOneOfEach() {
    const draft = await seedPost(h.prisma, { title: '초안글' });
    const published = await seedPublished(h.prisma, { title: '발행글' });
    const scheduled = await seedScheduled(h.prisma, { title: '예약글' });
    const editing = await seedPublished(h.prisma, { title: '수정중글' });
    await seedDraftOf(h.prisma, editing.id, editing.version);
    return { draft, published, scheduled, editing };
  }

  describe('목록', () => {
    it('응답은 items·page·size·totalItems·totalPages 이고 기본은 1쪽·20개다', async () => {
      const response = await h.get(POSTS_PATH);

      expect(response.status).toBe(OK);
      expect(Object.keys(response.body).sort()).toEqual(LIST_KEYS);
      expect(response.body).toMatchObject({
        items: [],
        page: 1,
        size: DEFAULT_PAGE_SIZE,
        totalItems: 0,
        totalPages: 0,
      });
    });

    it('status 를 주지 않으면 all 이고 모든 상태가 나온다', async () => {
      await seedOneOfEach();

      const body = await list();

      expect(body.totalItems).toBe(4);
      expect(titles(body).sort()).toEqual(['발행글', '수정중글', '예약글', '초안글']);
    });

    it('항목의 state 는 DRAFT·PUBLISHED·SCHEDULED, hasDraft 는 작업본 유무다', async () => {
      await seedOneOfEach();

      const body = await list('?status=all');
      const byTitle = Object.fromEntries(body.items.map((item) => [item.title, item]));

      expect(byTitle['초안글']).toMatchObject({ state: 'DRAFT', hasDraft: false });
      expect(byTitle['발행글']).toMatchObject({ state: 'PUBLISHED', hasDraft: false });
      expect(byTitle['예약글']).toMatchObject({ state: 'SCHEDULED', hasDraft: false });
      expect(byTitle['수정중글']).toMatchObject({ state: 'PUBLISHED', hasDraft: true });
    });

    it('draftUpdatedAt 은 작업본의 마지막 저장 시각이고, 작업본이 없으면 null 이다 (M5-04a)', async () => {
      const { editing } = await seedOneOfEach();
      const draft = await h.prisma.postDraft.findUniqueOrThrow({ where: { postId: editing.id } });

      const body = await list('?status=all');
      const byTitle = Object.fromEntries(body.items.map((item) => [item.title, item]));

      expect(byTitle['수정중글']?.draftUpdatedAt).toBe(draft.updatedAt.toISOString());
      for (const title of ['초안글', '발행글', '예약글']) {
        expect(byTitle[title]?.draftUpdatedAt).toBeNull();
      }
    });

    it('작업본을 다시 저장하면 draftUpdatedAt 만 바뀌고 글의 updatedAt 과 목록 순서는 그대로다 (M5-04a)', async () => {
      const editing = await seedPublished(h.prisma, {
        title: '수정중글',
        updatedAt: daysFromNow(-90),
      });
      await seedPublished(h.prisma, { title: '최근글', updatedAt: daysFromNow(-1) });
      const draft = await seedDraftOf(h.prisma, editing.id, editing.version);
      const before = (await list()).items.find((item) => item.id === editing.id);

      const saved = await h.put(`${postPath(editing.id)}/draft`, {
        draftId: draft.id,
        expectedVersion: draft.version,
        title: '다시 저장',
        contentMd: '본문',
        tags: [],
      });
      expect(saved.status).toBe(OK);

      const body = await list();
      const after = body.items.find((item) => item.id === editing.id);
      expect(titles(body)).toEqual(['최근글', '수정중글']);
      expect(after?.draftUpdatedAt).toBe((saved.body as AdminDetail).draft?.updatedAt);
      expect(Date.parse(after?.draftUpdatedAt ?? '')).toBeGreaterThan(
        Date.parse(before?.draftUpdatedAt ?? ''),
      );
      expect(after?.updatedAt).toBe(before?.updatedAt);
    });

    it('status=published 는 PUBLISHED 이고 발행일이 지난 글만 준다(예약 제외, 작업본 있는 글 포함)', async () => {
      await seedOneOfEach();

      expect(titles(await list('?status=published')).sort()).toEqual(['발행글', '수정중글']);
    });

    it('status=draft 는 DRAFT 상태 글만 준다(발행일이 남아 있어도 포함)', async () => {
      await seedOneOfEach();
      await seedPost(h.prisma, { title: '비공개로 돌린 글', publishedAt: daysFromNow(-3) });

      expect(titles(await list('?status=draft')).sort()).toEqual(['비공개로 돌린 글', '초안글']);
    });

    it('status=scheduled 는 PUBLISHED 이고 발행일이 미래인 글만 준다', async () => {
      await seedOneOfEach();

      expect(titles(await list('?status=scheduled'))).toEqual(['예약글']);
    });

    it('status=editing 은 작업본이 있는 글만 준다', async () => {
      await seedOneOfEach();

      const body = await list('?status=editing');

      expect(titles(body)).toEqual(['수정중글']);
      expect(body.items[0]?.hasDraft).toBe(true);
    });

    it('알 수 없는 status 는 400 VALIDATION_FAILED 다', async () => {
      const response = await h.get(`${POSTS_PATH}?status=unknown`);

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('q 는 제목 부분 일치이고 대소문자를 구분하지 않는다', async () => {
      await seedPost(h.prisma, { title: 'Learning NestJS Basics' });
      await seedPost(h.prisma, { title: '다른 글' });

      expect(titles(await list('?q=nestjs'))).toEqual(['Learning NestJS Basics']);
      expect(titles(await list('?q=BASICS'))).toEqual(['Learning NestJS Basics']);
      expect(titles(await list(`?q=${encodeURIComponent('다른')}`))).toEqual(['다른 글']);
    });

    it('q 는 앞뒤 공백을 지우고, 빈 값·공백뿐이면 필터가 없다', async () => {
      await seedPost(h.prisma, { title: 'Alpha' });
      await seedPost(h.prisma, { title: 'Beta' });

      expect(titles(await list('?q=%20%20alpha%20'))).toEqual(['Alpha']);
      expect((await list('?q=')).totalItems).toBe(2);
      expect((await list('?q=%20%20')).totalItems).toBe(2);
    });

    it('q 는 본문이 아니라 제목만 검색한다', async () => {
      await seedPost(h.prisma, { title: '제목', contentMd: 'needle in body' });

      expect((await list('?q=needle')).totalItems).toBe(0);
    });

    it('q 와 status 를 함께 쓰면 둘 다 만족하는 글만 준다', async () => {
      await seedPost(h.prisma, { title: 'Match 초안' });
      await seedPublished(h.prisma, { title: 'Match 발행' });

      expect(titles(await list('?status=draft&q=match'))).toEqual(['Match 초안']);
    });

    it('updatedAt 내림차순이고, 같으면 id 내림차순이다', async () => {
      const same = daysFromNow(-1);
      const oldest = await seedPost(h.prisma, { title: 'oldest', updatedAt: daysFromNow(-5) });
      const tieLow = await seedPost(h.prisma, { title: 'tie-low-id', updatedAt: same });
      const tieHigh = await seedPost(h.prisma, { title: 'tie-high-id', updatedAt: same });
      const newest = await seedPost(h.prisma, { title: 'newest', updatedAt: daysFromNow(0) });

      const body = await list();

      expect(body.items.map((item) => item.id)).toEqual([
        newest.id,
        tieHigh.id,
        tieLow.id,
        oldest.id,
      ]);
    });

    it('page·size 로 나누고 totalItems·totalPages 를 계산한다', async () => {
      for (let index = 1; index <= 5; index += 1) {
        await seedPost(h.prisma, { title: `글 ${index}`, updatedAt: daysFromNow(-index) });
      }

      const first = await list('?page=1&size=2');
      const third = await list('?page=3&size=2');
      const beyond = await list('?page=4&size=2');

      expect(titles(first)).toEqual(['글 1', '글 2']);
      expect(first).toMatchObject({ page: 1, size: 2, totalItems: 5, totalPages: 3 });
      expect(titles(third)).toEqual(['글 5']);
      expect(beyond.items).toEqual([]);
      expect(beyond.totalItems).toBe(5);
    });

    it('size 를 주지 않으면 20개씩 보여 준다', async () => {
      for (let index = 0; index < DEFAULT_PAGE_SIZE + 5; index += 1) {
        await seedPost(h.prisma, { title: `bulk ${index}` });
      }

      const body = await list();

      expect(body.items).toHaveLength(DEFAULT_PAGE_SIZE);
      expect(body).toMatchObject({ size: DEFAULT_PAGE_SIZE, totalItems: 25, totalPages: 2 });
    });

    it.each([[`size=${MAX_PAGE_SIZE + 1}`], ['size=0'], ['page=0'], ['page=abc']])(
      '범위를 벗어난 쪽 매개변수(%s)는 400 이다',
      async (query) => {
        const response = await h.get(`${POSTS_PATH}?${query}`);

        expect(response.status).toBe(BAD_REQUEST);
        expect(response.body.code).toBe('VALIDATION_FAILED');
      },
    );

    it('size 최대값 50 은 허용한다', async () => {
      const body = await list(`?size=${MAX_PAGE_SIZE}`);

      expect(body.size).toBe(MAX_PAGE_SIZE);
    });

    it('로그인하지 않으면 401 이다', async () => {
      const response = await h.anonymous().get(POSTS_PATH);

      expect(response.status).toBe(401);
    });
  });

  describe('상세', () => {
    it('작업본이 없으면 { post, draft: null } 이다', async () => {
      const seeded = await seedPublished(h.prisma, { title: '상세', contentMd: '본문 원문' });

      const response = await h.get(postPath(seeded.id));

      expect(response.status).toBe(OK);
      const body = response.body as AdminDetail;
      expect(body.draft).toBeNull();
      expect(body.post).toMatchObject({
        id: seeded.id,
        slug: seeded.slug,
        title: '상세',
        contentMd: '본문 원문',
        state: 'PUBLISHED',
        version: 1,
      });
    });

    it('작업본이 있으면 draft 에 작업본 내용·draftId·baseVersion·version 이 함께 온다', async () => {
      const seeded = await seedPublished(h.prisma, { title: '공개 제목' });
      const draft = await seedDraftOf(h.prisma, seeded.id, seeded.version);

      const response = await h.get(postPath(seeded.id));

      const body = response.body as AdminDetail;
      expect(body.post.title).toBe('공개 제목');
      expect(body.draft).toMatchObject({
        draftId: draft.id,
        baseVersion: seeded.version,
        version: 1,
        title: '작업본 제목',
        contentMd: '작업본 본문',
        tags: ['작업본태그'],
      });
    });

    it('예약된 글의 state 는 SCHEDULED 다', async () => {
      const seeded = await seedScheduled(h.prisma);

      const response = await h.get(postPath(seeded.id));

      expect((response.body as AdminDetail).post.state).toBe('SCHEDULED');
    });

    it('없는 글은 404 POST_NOT_FOUND 다', async () => {
      const response = await h.get(postPath(NOT_EXISTING_ID));

      expect(response.status).toBe(404);
      expect(response.body.code).toBe('POST_NOT_FOUND');
    });
  });
});
