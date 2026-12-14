import { randomUUID } from 'node:crypto';
import { POSTS_PATH } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  mediaPath,
  type MediaHarness,
  seedMedia,
  UPLOAD_BASE,
  usedPathsOf,
} from './fixtures/media-app';

// M3-08 Codex r2 재현: Markdown 문자 참조(&#46; &#x2e; &period; &#63; &#35;)가 든 이미지·링크 목적지는
// 프론트(remark)가 /uploads/2026/12/<id>.webp 로 해석한다. 사용처로 기록되고 삭제는 409 여야 한다. 실제 PostgreSQL.

const CREATED = 201;
const CONFLICT = 409;

describe('Codex r2 재현: Markdown 문자 참조 URL (실제 PostgreSQL)', () => {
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

  const newMedia = () =>
    seedMedia(h.prisma, { path: `2026/12/${randomUUID()}.webp`, withFile: true });
  const idOf = (path: string) => path.slice('2026/12/'.length, -'.webp'.length);

  const save = async (contentMd: string) => {
    const response = await h.post(POSTS_PATH, { title: 'entity', contentMd, tags: [] });
    expect(response.status).toBe(CREATED);
    return (response.body as { post: { id: number } }).post.id;
  };

  describe('문자 참조를 해석한 목적지가 같은 Media 의 사용처다 (삭제는 409)', () => {
    const base = UPLOAD_BASE;
    const CASES: Array<[string, (id: string) => string]> = [
      ['이미지 + 10진 참조(&#46;)', (id) => `![](${base}/2026/12/${id}&#46;webp)`],
      ['이미지 + 16진 참조(&#x2e;)', (id) => `![](${base}/2026/12/${id}&#x2e;webp)`],
      ['이미지 + 이름 참조(&period;)', (id) => `![](${base}/2026/12/${id}&period;webp)`],
      ['링크 + 10진 참조', (id) => `[다운로드](${base}/2026/12/${id}&#46;webp)`],
      ['이미지 + 쿼리 참조(&#63;)', (id) => `![](${base}/2026/12/${id}.webp&#63;w=100)`],
      ['이미지 + 해시 참조(&#35;)', (id) => `![](${base}/2026/12/${id}.webp&#35;top)`],
      ['이미지 + 폴더 구분자 참조(&#47;)', (id) => `![](${base}/2026&#47;12/${id}.webp)`],
      ['제목이 있는 이미지 + 참조', (id) => `![a](${base}/2026/12/${id}&#46;webp "제목")`],
      ['꺾쇠 목적지 + 참조', (id) => `![a](<${base}/2026/12/${id}&#46;webp>)`],
      ['참조 정의([x]: …)', (id) => `![그림][x]\n\n[x]: ${base}/2026/12/${id}&#46;webp`],
      ['참조 정의만 있는 경우', (id) => `[x]: ${base}/2026/12/${id}&#46;webp`],
    ];

    it.each(CASES)('%s', async (_name, build) => {
      const media = await newMedia();

      const postId = await save(build(idOf(media.path)));

      expect(await usedPathsOf(h.prisma, 'post', postId)).toEqual([media.path]);
      const removed = await h.del(mediaPath(media.id));
      expect(removed.status).toBe(CONFLICT);
      expect(removed.body.code).toBe('MEDIA_IN_USE');
    });
  });

  describe('회귀: 원문 정규식으로 잡히던 경우는 계속 기록한다', () => {
    it('링크·이미지가 아닌 일반 텍스트 안의 URL', async () => {
      const media = await newMedia();

      const postId = await save(`원본은 ${UPLOAD_BASE}/${media.path} 에 있다.`);

      expect(await usedPathsOf(h.prisma, 'post', postId)).toEqual([media.path]);
    });

    it('HTML 속성(src="…")의 URL', async () => {
      const media = await newMedia();

      const postId = await save(`<img src="${UPLOAD_BASE}/${media.path}">`);

      expect(await usedPathsOf(h.prisma, 'post', postId)).toEqual([media.path]);
    });

    it('문자 참조 없는 일반 이미지·링크', async () => {
      const [image, link] = [await newMedia(), await newMedia()];

      const postId = await save(
        `![](${UPLOAD_BASE}/${image.path})\n[x](${UPLOAD_BASE}/${link.path})`,
      );

      expect(await usedPathsOf(h.prisma, 'post', postId)).toEqual([image.path, link.path].sort());
    });

    it('코드 블록 안의 URL 은 현재처럼 기록한다(넉넉히 기록하는 쪽이 안전)', async () => {
      const media = await newMedia();

      const postId = await save(`\`\`\`\n${UPLOAD_BASE}/${media.path}\n\`\`\``);

      expect(await usedPathsOf(h.prisma, 'post', postId)).toEqual([media.path]);
    });

    it('문자 참조와 일반 URL 이 함께 있어도 둘 다 기록한다', async () => {
      const [plain, encoded] = [await newMedia(), await newMedia()];

      const postId = await save(
        `![](${UPLOAD_BASE}/${plain.path})\n![](${UPLOAD_BASE}/2026/12/${idOf(encoded.path)}&#46;webp)`,
      );

      expect(await usedPathsOf(h.prisma, 'post', postId)).toEqual(
        [plain.path, encoded.path].sort(),
      );
    });
  });

  describe('문자 참조로 기준 경로 밖을 가리키면 무시한다', () => {
    it.each([
      ['&#46;&#46; (점 두 개 참조)', (path: string) => `${UPLOAD_BASE}/&#46;&#46;/${path}`],
      ['&#x2e;&#x2e;', (path: string) => `${UPLOAD_BASE}/&#x2e;&#x2e;/${path}`],
      ['&period;&period;', (path: string) => `${UPLOAD_BASE}/&period;&period;/${path}`],
      ['.&#46; 섞기', (path: string) => `${UPLOAD_BASE}/.&#46;/${path}`],
      ['여러 단계', (path: string) => `${UPLOAD_BASE}/2026/&#46;&#46;/&#46;&#46;/${path}`],
    ])('%s → 사용처가 아니고 저장은 성공한다', async (_name, build) => {
      const media = await newMedia();

      await save(`![밖](${build(media.path)})`);

      expect(await h.prisma.mediaUsage.count()).toBe(0);
    });
  });
});
