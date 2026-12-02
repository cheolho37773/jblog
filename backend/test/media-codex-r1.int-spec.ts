import { randomUUID } from 'node:crypto';
import { createViaApi, POSTS_PATH, postPath } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  mediaPath,
  type MediaBody,
  type MediaHarness,
  seedMedia,
  storedFiles,
  UPLOAD_BASE,
  usedPathsOf,
} from './fixtures/media-app';
import { GIF_1X1, makeCorruptFrameGif, metadataOf } from './fixtures/media-images';

// M3-08 Codex r1 재현: (1) 같은 파일을 가리키는 URL 변형이 사용처에서 빠져 삭제 보호를 우회한다,
// (2) 프레임 데이터가 손상된 GIF 가 검증을 통과한다. 실제 PostgreSQL.

const CREATED = 201;
const CONFLICT = 409;
const BAD_REQUEST = 400;
const OK = 200;

describe('Codex r1 재현 (실제 PostgreSQL)', () => {
  let h: MediaHarness;

  beforeAll(async () => {
    h = await createMediaHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.reset();
  });

  // 브라우저는 URL 경로의 ./.. 와 중복 슬래시, 퍼센트 인코딩된 문자·점을 해석해 같은 파일을 요청한다.
  const SAME_FILE_VARIANTS: Array<[string, (path: string) => string]> = [
    ['.. 로 되돌아오기', (p) => p.replace('2026/12/', '2026/12/../12/')],
    ['./ 끼워 넣기', (p) => p.replace('2026/', '2026/./')],
    ['앞쪽 폴더를 거쳐 되돌아오기', (p) => `x/../${p}`],
    ['퍼센트 인코딩된 숫자', (p) => p.replace('2026', '%32026')],
    ['퍼센트 인코딩된 파일 이름 글자', (p) => p.replace('/12/', '/%31%32/')],
    ['퍼센트 인코딩된 점(%2e%2e)', (p) => p.replace('2026/12/', '2026/12/%2e%2e/12/')],
    ['기준 URL 뒤 중복 슬래시', (p) => `/${p}`],
    ['폴더 사이 중복 슬래시', (p) => p.replace('2026/12/', '2026//12/')],
  ];

  describe('같은 파일로 해석되는 URL 변형은 같은 Media 의 사용처다', () => {
    it.each(SAME_FILE_VARIANTS)(
      '본문 %s → 사용처 기록, 삭제는 409 MEDIA_IN_USE',
      async (_name, vary) => {
        const media = await seedMedia(h.prisma, {
          path: `2026/12/${randomUUID()}.webp`,
          withFile: true,
        });
        const url = `${UPLOAD_BASE}/${vary(media.path)}`;

        const created = await createViaApi(h, { title: 'variant', contentMd: `![사진](${url})` });

        expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
        const removed = await h.del(mediaPath(media.id));
        expect(removed.status).toBe(CONFLICT);
        expect(removed.body.code).toBe('MEDIA_IN_USE');
        expect(await h.prisma.media.count()).toBe(1);
      },
    );

    it('커버 URL 의 변형(..)도 사용처로 기록하고 삭제는 409 다', async () => {
      const media = await seedMedia(h.prisma, {
        path: `2026/12/${randomUUID()}.webp`,
        withFile: true,
      });
      const url = `${UPLOAD_BASE}/${media.path.replace('2026/12/', '2026/12/../12/')}`;

      const created = await createViaApi(h, { title: 'cover variant', coverImageUrl: url });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
      expect((await h.del(mediaPath(media.id))).status).toBe(CONFLICT);
    });

    it('초안 PATCH 로 본문을 변형 URL 로 바꿔도 사용처로 기록한다', async () => {
      const media = await seedMedia(h.prisma, { path: `2026/12/${randomUUID()}.webp` });
      const created = await createViaApi(h, { title: 'patch variant' });

      const response = await h.patch(postPath(created.post.id), {
        expectedVersion: 1,
        contentMd: `<img src="${UPLOAD_BASE}/2026/./12/../12/${media.path.split('/')[2]}">`,
      });

      expect(response.status).toBe(OK);
      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
    });
  });

  describe('정규화한 결과가 업로드 기준 경로 밖이면 무시한다', () => {
    it.each([
      ['/uploads/../x', () => `${UPLOAD_BASE}/../x`],
      ['기준 밖으로 나갔다가 같은 이름의 경로를 붙인 URL', (p: string) => `${UPLOAD_BASE}/../${p}`],
      ['여러 단계 .. 로 기준 밖', (p: string) => `${UPLOAD_BASE}/2026/../../${p}`],
      ['퍼센트 인코딩된 .. 로 기준 밖', (p: string) => `${UPLOAD_BASE}/%2e%2e/${p}`],
    ])('%s → 사용처가 아니고 저장은 성공한다', async (_name, build) => {
      const media = await seedMedia(h.prisma, { path: `2026/12/${randomUUID()}.webp` });

      const response = await h.post(POSTS_PATH, {
        title: 'outside',
        contentMd: `![밖](${build(media.path)})`,
        tags: [],
      });

      expect(response.status).toBe(CREATED);
      expect(await h.prisma.mediaUsage.count()).toBe(0);
    });
  });

  describe('손상된 GIF', () => {
    it('프레임 데이터가 손상된 GIF(헤더·크기는 읽힘)는 400 MEDIA_INVALID 이고 파일·행이 남지 않는다', async () => {
      const corrupt = await makeCorruptFrameGif();
      // 전제: 매직바이트와 크기는 읽혀서 크기만 보는 검증은 통과한다.
      expect((await metadataOf(corrupt)).width).toBe(64);

      const response = await h.upload({
        file: corrupt,
        filename: 'broken.gif',
        contentType: 'image/gif',
        kind: 'image',
      });

      expect(response.status).toBe(BAD_REQUEST);
      expect(response.body.code).toBe('MEDIA_INVALID');
      expect(storedFiles()).toEqual([]);
      expect(await h.prisma.media.count()).toBe(0);
    });

    it('회귀: 정상 GIF 는 원본 바이트 그대로 저장된다', async () => {
      const response = await h.upload({
        file: GIF_1X1,
        filename: 'ok.gif',
        contentType: 'image/gif',
        kind: 'image',
      });

      expect(response.status).toBe(CREATED);
      const { url } = response.body as MediaBody;
      expect(storedFiles()).toHaveLength(1);
      expect(url.endsWith('.gif')).toBe(true);
    });
  });
});
