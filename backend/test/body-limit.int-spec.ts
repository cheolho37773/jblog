import request from 'supertest';
import { CSRF_HEADER, CSRF_VALUE } from './fixtures/auth-http';
import { withAccess } from './fixtures/auth-session';
import {
  type AdminDetail,
  createHarness,
  type Harness,
  POSTS_PATH,
  postPath,
  seedPost,
  seedPublished,
} from './fixtures/admin-posts-app';

// M3-11 판정 5 (개발자 G2, 백엔드 v0.3.7 §9): JSON 본문 한도 1MB. 긴 글(약 600KB)은 저장되고,
// 1MB를 넘는 본문은 413 PAYLOAD_TOO_LARGE 공통 에러다. 멀티파트 업로드 한도(§5.5)는 media-upload 테스트가 본다.
// 앱은 bootstrap 의 createApp 을 그대로 쓰므로 실제 본문 파서 설정을 거친다. 실제 PostgreSQL.

const CREATED = 201;
const OK = 200;
const PAYLOAD_TOO_LARGE = 413;
const ONE_MB = 1024 * 1024;
// 한글 1자는 UTF-8 3바이트다. 200,000자 ≈ 600KB(1MB 안), 미리보기 한도(200,000자)와 같은 길이다.
const LONG_KOREAN_CHARS = 200_000;
const LONG_ASCII_BYTES = 600 * 1024;
const OVER_LIMIT_BYTES = ONE_MB + 64 * 1024;

const longKorean = (): string => '가'.repeat(LONG_KOREAN_CHARS);
const longAscii = (): string => 'a'.repeat(LONG_ASCII_BYTES);
const overLimit = (): string => 'b'.repeat(OVER_LIMIT_BYTES);
const bytesOf = (text: string): number => Buffer.byteLength(text, 'utf8');

describe('JSON 본문 한도 1MB (실제 PostgreSQL)', () => {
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

  describe('1MB 안의 긴 글은 저장된다', () => {
    it('한글 200,000자(약 600KB) 새 글 생성 → 201, 본문이 그대로 저장된다', async () => {
      const contentMd = longKorean();
      expect(bytesOf(contentMd)).toBeGreaterThan(500 * 1024);
      expect(bytesOf(contentMd)).toBeLessThan(ONE_MB);

      const response = await h.post(POSTS_PATH, { title: '긴 글', contentMd, tags: [] });

      expect(response.status).toBe(CREATED);
      const { post } = response.body as AdminDetail;
      const detail = await h.get(postPath(post.id));
      expect((detail.body as AdminDetail).post.contentMd).toBe(contentMd);
    });

    it('초안 PATCH 약 600KB → 200', async () => {
      const draft = await seedPost(h.prisma, { title: '초안' });

      const response = await h.patch(postPath(draft.id), {
        expectedVersion: draft.version,
        contentMd: longAscii(),
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).post.contentMd).toHaveLength(LONG_ASCII_BYTES);
    });

    it('발행 글 작업본 PUT 약 600KB → 200', async () => {
      const published = await seedPublished(h.prisma, { title: '발행 글' });

      const response = await h.put(postPath(`${published.id}/draft`), {
        title: '발행 글',
        contentMd: longKorean(),
        tags: [],
        expectedPostVersion: published.version,
      });

      expect(response.status).toBe(OK);
      expect((response.body as AdminDetail).draft?.contentMd).toHaveLength(LONG_KOREAN_CHARS);
    });
  });

  describe('1MB를 넘는 본문은 413 PAYLOAD_TOO_LARGE', () => {
    it('새 글 생성 → 413 공통 에러 형식이고 글이 만들어지지 않는다', async () => {
      const response = await h.post(POSTS_PATH, {
        title: '너무 긴 글',
        contentMd: overLimit(),
        tags: [],
      });

      expect(response.status).toBe(PAYLOAD_TOO_LARGE);
      expect(response.body).toMatchObject({
        statusCode: PAYLOAD_TOO_LARGE,
        code: 'PAYLOAD_TOO_LARGE',
      });
      expect(await h.prisma.post.count()).toBe(0);
    });

    it('초안 PATCH → 413이고 글·버전이 바뀌지 않는다', async () => {
      const draft = await seedPost(h.prisma, { title: '그대로', contentMd: '원래 본문' });

      const response = await h.patch(postPath(draft.id), {
        expectedVersion: draft.version,
        contentMd: overLimit(),
      });

      expect(response.status).toBe(PAYLOAD_TOO_LARGE);
      expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
      const stored = await h.prisma.post.findUniqueOrThrow({ where: { id: draft.id } });
      expect(stored.version).toBe(draft.version);
      expect(stored.contentMd).toBe('원래 본문');
    });
  });

  // ④ 독립 검증: 한도 경계. '1mb'는 body-parser 기준 1,048,576바이트이고 같으면 받는다(초과만 413).
  // 본문을 정확한 바이트 수의 JSON 글자로 만들어 그대로 보낸다(supertest가 다시 직렬화하지 않게 글자로 보낸다).
  describe('경계 (④ 독립 검증)', () => {
    const exactJson = (totalBytes: number): string => {
      const head = '{"title":"경계 글","tags":[],"contentMd":"';
      const tail = '"}';
      const padding = totalBytes - bytesOf(head) - bytesOf(tail);
      const json = `${head}${'c'.repeat(padding)}${tail}`;
      expect(bytesOf(json)).toBe(totalBytes);
      return json;
    };
    const postRaw = (json: string) =>
      withAccess(request(h.app.getHttpServer()).post(POSTS_PATH), h.admin.access)
        .set(CSRF_HEADER, CSRF_VALUE)
        .set('Content-Type', 'application/json')
        .send(json);

    it('JSON 본문이 정확히 1MB(1,048,576바이트)면 201로 저장된다', async () => {
      const response = await postRaw(exactJson(ONE_MB));

      expect(response.status).toBe(CREATED);
      expect(await h.prisma.post.count()).toBe(1);
    });

    it('JSON 본문이 1MB + 1바이트면 413 PAYLOAD_TOO_LARGE이고 글이 만들어지지 않는다', async () => {
      const response = await postRaw(exactJson(ONE_MB + 1));

      expect(response.status).toBe(PAYLOAD_TOO_LARGE);
      expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
      expect(await h.prisma.post.count()).toBe(0);
    });
  });
});
