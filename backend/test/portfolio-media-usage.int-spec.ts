import { createViaApi, eventsOf } from './fixtures/admin-posts-app';
import {
  createMediaHarness,
  fileExists,
  imageMarkdown,
  MEDIA_PATH,
  type MediaHarness,
  type MediaListBody,
  mediaPath,
  seedMedia,
  urlOf,
  usagesOfMedia,
  usedPathsOf,
} from './fixtures/media-app';
import { withFailingInserts } from './fixtures/admin-posts-app';
import {
  ADMIN_EXPERIENCES_PATH,
  ADMIN_PROFILE_PATH,
  type AdminExperienceBody,
  experiencePath,
  expectApiError,
  insertExperience,
  PROFILE_ROW_ID,
  profileBody,
} from './fixtures/portfolio';

// M4-02 동작 규약 M1~M5: 프로필·경력의 미디어 사용처(media_usages)와 삭제 보호 (백엔드 §5.5). 실제 PostgreSQL.
// Media 행은 DB 에 직접 넣고(업로드 변환에 기대지 않는다), 프로필·경력은 실제 HTTP 로 저장한다.

const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const CONFLICT = 409;
const SERVER_ERROR = 500;
const OWNER_PROFILE = 'profile';
const OWNER_EXPERIENCE = 'experience';
const PROFILE_OWNER_ID = String(PROFILE_ROW_ID);

const EXPERIENCE_BODY = {
  company: 'Acme',
  role: 'Engineer',
  startedOn: '2024-01-01',
  description: '더미 업무 설명',
};

describe('프로필·경력 미디어 사용처와 삭제 보호 (실제 PostgreSQL)', () => {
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

  const saveProfile = (overrides: Parameters<typeof profileBody>[0]) =>
    h.put(ADMIN_PROFILE_PATH, profileBody(overrides));
  const createExperience = (body: Record<string, unknown>) => h.post(ADMIN_EXPERIENCES_PATH, body);
  const profileUsage = () => usedPathsOf(h.prisma, OWNER_PROFILE, PROFILE_OWNER_ID);
  const experienceUsage = (id: number) => usedPathsOf(h.prisma, OWNER_EXPERIENCE, id);
  const usageTotal = () => h.prisma.mediaUsage.count();
  const newImage = () => seedMedia(h.prisma);
  const newDocument = () =>
    seedMedia(h.prisma, { kind: 'DOCUMENT', path: `docs/${crypto.randomUUID()}.pdf` });

  describe('프로필 (M1·M2)', () => {
    it('avatarUrl·resumeUrl 이 업로드 파일이면 ownerType profile, ownerId 1 로 기록한다', async () => {
      const avatar = await newImage();
      const resume = await newDocument();

      const response = await saveProfile({
        avatarUrl: urlOf(avatar.path),
        resumeUrl: urlOf(resume.path),
      });

      expect(response.status).toBe(OK);
      expect(await usagesOfMedia(h.prisma, avatar.id)).toEqual([
        { ownerType: OWNER_PROFILE, ownerId: PROFILE_OWNER_ID },
      ]);
      expect(await usagesOfMedia(h.prisma, resume.id)).toEqual([
        { ownerType: OWNER_PROFILE, ownerId: PROFILE_OWNER_ID },
      ]);
    });

    it('아바타와 이력서가 같은 파일이면 사용처는 1건이다', async () => {
      const media = await newImage();

      await saveProfile({ avatarUrl: urlOf(media.path), resumeUrl: urlOf(media.path) });

      expect(await usagesOfMedia(h.prisma, media.id)).toHaveLength(1);
    });

    it('다시 저장하면 사용처를 통째로 바꾼다(교체: 옛 파일은 풀리고 새 파일이 잡힌다)', async () => {
      const oldAvatar = await newImage();
      const newAvatar = await newImage();
      await saveProfile({ avatarUrl: urlOf(oldAvatar.path) });

      await saveProfile({ avatarUrl: urlOf(newAvatar.path) });

      expect(await profileUsage()).toEqual([newAvatar.path]);
      expect(await usagesOfMedia(h.prisma, oldAvatar.id)).toEqual([]);
    });

    it('avatarUrl·resumeUrl 을 null 로 저장하면 사용처가 모두 사라진다', async () => {
      const avatar = await newImage();
      const resume = await newDocument();
      await saveProfile({ avatarUrl: urlOf(avatar.path), resumeUrl: urlOf(resume.path) });

      await saveProfile({ avatarUrl: null, resumeUrl: null });

      expect(await usageTotal()).toBe(0);
    });

    it('둘 중 하나만 바꾸면 나머지 사용처는 유지된다', async () => {
      const avatar = await newImage();
      const resume = await newDocument();
      await saveProfile({ avatarUrl: urlOf(avatar.path), resumeUrl: urlOf(resume.path) });

      await saveProfile({ avatarUrl: urlOf(avatar.path), resumeUrl: null });

      expect(await profileUsage()).toEqual([avatar.path]);
    });

    it('외부 URL·Media 행이 없는 경로는 저장은 되고 사용처는 남지 않는다', async () => {
      const response = await saveProfile({
        avatarUrl: 'https://example.com/me.png',
        resumeUrl: urlOf('2026/12/00000000-0000-4000-8000-000000000000.webp'),
      });

      expect(response.status).toBe(OK);
      expect(response.body.avatarUrl).toBe('https://example.com/me.png');
      expect(await usageTotal()).toBe(0);
    });

    it('같은 값을 다시 저장해도 사용처는 그대로 1건이다', async () => {
      const media = await newImage();
      await saveProfile({ avatarUrl: urlOf(media.path) });

      await saveProfile({ avatarUrl: urlOf(media.path) });

      expect(await usagesOfMedia(h.prisma, media.id)).toHaveLength(1);
    });

    it('거부된 저장(400)은 사용처를 바꾸지 않는다', async () => {
      const media = await newImage();
      const other = await newImage();
      await saveProfile({ avatarUrl: urlOf(media.path) });

      const response = await saveProfile({ avatarUrl: urlOf(other.path), email: 'not-an-email' });

      expect(response.status).toBe(400);
      expect(await profileUsage()).toEqual([media.path]);
    });

    it('저장 도중 실패하면(이벤트 기록 실패) 프로필·사용처 모두 이전 그대로다(같은 트랜잭션)', async () => {
      const first = await newImage();
      const second = await newImage();
      await saveProfile({ avatarUrl: urlOf(first.path), name: '처음' });
      const eventsBefore = await eventsOf(h.prisma);

      const response = await withFailingInserts(h.prisma, 'revalidate_events', () =>
        saveProfile({ avatarUrl: urlOf(second.path), name: '바뀜' }),
      );

      expect(response.status).toBeGreaterThanOrEqual(SERVER_ERROR);
      expect(await profileUsage()).toEqual([first.path]);
      expect(
        (await h.prisma.profile.findUniqueOrThrow({ where: { id: PROFILE_ROW_ID } })).name,
      ).toBe('처음');
      expect(await eventsOf(h.prisma)).toEqual(eventsBefore);
    });
  });

  describe('경력 logoUrl (M1·M2)', () => {
    it('생성 시 logoUrl 이 업로드 파일이면 ownerType experience, ownerId 경력 id 로 기록한다', async () => {
      const logo = await newImage();

      const response = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(logo.path) });

      expect(response.status).toBe(CREATED);
      expect(await usagesOfMedia(h.prisma, logo.id)).toEqual([
        { ownerType: OWNER_EXPERIENCE, ownerId: String((response.body as AdminExperienceBody).id) },
      ]);
    });

    it('수정으로 logoUrl 을 바꾸면 교체하고, null 로 비우면 사용처가 사라진다', async () => {
      const first = await newImage();
      const second = await newImage();
      const created = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(first.path) });
      const id = (created.body as AdminExperienceBody).id;

      const replaced = await h.patch(experiencePath(id), { logoUrl: urlOf(second.path) });
      const afterReplace = await experienceUsage(id);
      const cleared = await h.patch(experiencePath(id), { logoUrl: null });

      expect(replaced.status).toBe(OK);
      expect(afterReplace).toEqual([second.path]);
      expect(cleared.status).toBe(OK);
      expect(await usageTotal()).toBe(0);
    });

    it('logoUrl 을 안 건드리는 수정은 사용처를 유지한다', async () => {
      const logo = await newImage();
      const created = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(logo.path) });
      const id = (created.body as AdminExperienceBody).id;

      await h.patch(experiencePath(id), { role: 'Lead' });

      expect(await experienceUsage(id)).toEqual([logo.path]);
    });

    it('경력을 지우면 그 경력의 사용처도 지운다(다른 경력의 사용처는 유지)', async () => {
      const logo = await newImage();
      const first = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(logo.path) });
      const second = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(logo.path) });
      const firstId = (first.body as AdminExperienceBody).id;
      const secondId = (second.body as AdminExperienceBody).id;
      expect(await usagesOfMedia(h.prisma, logo.id)).toHaveLength(2);

      const response = await h.del(experiencePath(firstId));

      expect(response.status).toBe(NO_CONTENT);
      expect(await usagesOfMedia(h.prisma, logo.id)).toEqual([
        { ownerType: OWNER_EXPERIENCE, ownerId: String(secondId) },
      ]);
    });

    it('외부 URL·없는 경로 logoUrl 은 저장은 되고 사용처는 남지 않는다', async () => {
      const external = await createExperience({
        ...EXPERIENCE_BODY,
        logoUrl: 'https://example.com/l.png',
      });
      const missing = await createExperience({
        ...EXPERIENCE_BODY,
        logoUrl: urlOf('2026/12/00000000-0000-4000-8000-000000000001.webp'),
      });

      expect([external.status, missing.status]).toEqual([CREATED, CREATED]);
      expect(await usageTotal()).toBe(0);
    });

    it('거부된 수정(404·400)은 사용처를 바꾸지 않는다', async () => {
      const logo = await newImage();
      const other = await newImage();
      const created = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(logo.path) });
      const id = (created.body as AdminExperienceBody).id;

      const invalidDates = await h.patch(experiencePath(id), {
        logoUrl: urlOf(other.path),
        startedOn: '2099-01-01',
        endedOn: '2098-01-01',
      });
      const missing = await h.patch(experiencePath(999_999), { logoUrl: urlOf(other.path) });

      expect(invalidDates.status).toBe(400);
      expect(missing.status).toBe(404);
      expect(await experienceUsage(id)).toEqual([logo.path]);
      expect(await usagesOfMedia(h.prisma, other.id)).toEqual([]);
    });
  });

  describe('삭제 보호와 목록 (M3)', () => {
    it('프로필이 쓰는 파일 삭제는 409 MEDIA_IN_USE + 사용처(profile)이고 행·파일은 그대로다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      await saveProfile({ avatarUrl: urlOf(media.path) });

      const response = await h.del(mediaPath(media.id));

      expectApiError(response, {
        status: CONFLICT,
        code: 'MEDIA_IN_USE',
        path: mediaPath(media.id),
        extraKeys: ['usages'],
      });
      expect(response.body.usages).toEqual([
        { ownerType: OWNER_PROFILE, ownerId: PROFILE_OWNER_ID },
      ]);
      expect(await h.prisma.media.count()).toBe(1);
      expect(fileExists(media.path)).toBe(true);
    });

    it('경력이 쓰는 파일 삭제는 409 MEDIA_IN_USE + 사용처(experience)다', async () => {
      const media = await seedMedia(h.prisma, { withFile: true });
      const created = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(media.path) });

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.code).toBe('MEDIA_IN_USE');
      expect(response.body.usages).toEqual([
        { ownerType: OWNER_EXPERIENCE, ownerId: String((created.body as AdminExperienceBody).id) },
      ]);
    });

    it('글·프로필·경력이 함께 쓰면 사용처 목록에 모두 나온다', async () => {
      const media = await seedMedia(h.prisma);
      const post = await createViaApi(h, { title: '글', coverImageUrl: urlOf(media.path) });
      const experience = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(media.path) });
      await saveProfile({ avatarUrl: urlOf(media.path) });

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(CONFLICT);
      expect(response.body.usages).toHaveLength(3);
      expect(response.body.usages).toEqual(
        expect.arrayContaining([
          { ownerType: 'post', ownerId: String(post.post.id) },
          { ownerType: OWNER_PROFILE, ownerId: PROFILE_OWNER_ID },
          {
            ownerType: OWNER_EXPERIENCE,
            ownerId: String((experience.body as AdminExperienceBody).id),
          },
        ]),
      );
    });

    it('프로필 값을 바꾸면 옛 파일은 삭제할 수 있다(204, 행·파일 삭제)', async () => {
      const oldAvatar = await seedMedia(h.prisma, { withFile: true });
      const newAvatar = await newImage();
      await saveProfile({ avatarUrl: urlOf(oldAvatar.path) });
      await saveProfile({ avatarUrl: urlOf(newAvatar.path) });

      const response = await h.del(mediaPath(oldAvatar.id));

      expect(response.status).toBe(NO_CONTENT);
      expect(await h.prisma.media.count({ where: { id: oldAvatar.id } })).toBe(0);
      expect(fileExists(oldAvatar.path)).toBe(false);
    });

    it('프로필을 비우면 파일을 삭제할 수 있다', async () => {
      const media = await newImage();
      await saveProfile({ resumeUrl: urlOf(media.path) });
      await saveProfile({ resumeUrl: null });

      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(NO_CONTENT);
    });

    it('경력을 지우면 그 로고 파일을 삭제할 수 있다', async () => {
      const media = await newImage();
      const created = await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(media.path) });
      const blocked = await h.del(mediaPath(media.id));
      await h.del(experiencePath((created.body as AdminExperienceBody).id));

      const response = await h.del(mediaPath(media.id));

      expect(blocked.status).toBe(CONFLICT);
      expect(response.status).toBe(NO_CONTENT);
    });

    it('미디어 목록의 usageCount 와 unused=true 에 프로필·경력 사용처가 반영된다', async () => {
      const profileMedia = await newImage();
      const logoMedia = await newImage();
      const both = await newImage();
      const free = await newImage();
      await saveProfile({ avatarUrl: urlOf(profileMedia.path), resumeUrl: urlOf(both.path) });
      await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(logoMedia.path) });
      await createExperience({ ...EXPERIENCE_BODY, logoUrl: urlOf(both.path) });

      const all = (await h.get(MEDIA_PATH)).body as MediaListBody;
      const unused = (await h.get(`${MEDIA_PATH}?unused=true`)).body as MediaListBody;

      const counts = Object.fromEntries(all.items.map((item) => [item.id, item.usageCount]));
      expect(counts).toEqual({
        [profileMedia.id]: 1,
        [logoMedia.id]: 1,
        [both.id]: 2,
        [free.id]: 0,
      });
      expect(unused.items.map((item) => item.id)).toEqual([free.id]);
    });
  });

  describe('글·작업본 사용처 회귀 (M4·M5)', () => {
    it('프로필 저장·비우기는 글의 사용처를 건드리지 않는다', async () => {
      const media = await newImage();
      const post = await createViaApi(h, {
        title: '글',
        contentMd: imageMarkdown(media.path),
      });
      await saveProfile({ avatarUrl: urlOf(media.path) });

      await saveProfile({ avatarUrl: null });

      expect(await usagesOfMedia(h.prisma, media.id)).toEqual([
        { ownerType: 'post', ownerId: String(post.post.id) },
      ]);
    });

    it('글 저장은 프로필·경력의 사용처를 건드리지 않는다', async () => {
      const media = await newImage();
      await saveProfile({ avatarUrl: urlOf(media.path) });
      const experience = await insertExperience(h.prisma, { logoUrl: urlOf(media.path) });
      await h.prisma.mediaUsage.create({
        data: { mediaId: media.id, ownerType: OWNER_EXPERIENCE, ownerId: String(experience.id) },
      });

      await createViaApi(h, { title: '다른 글', contentMd: '본문' });

      expect(await usagesOfMedia(h.prisma, media.id)).toEqual([
        { ownerType: OWNER_EXPERIENCE, ownerId: String(experience.id) },
        { ownerType: OWNER_PROFILE, ownerId: PROFILE_OWNER_ID },
      ]);
    });

    it('글 본문에 쓴 파일이 프로필 사용처 없이도 글 저장으로 계속 기록된다(글 동작 불변)', async () => {
      const media = await newImage();

      const created = await createViaApi(h, { title: '글', coverImageUrl: urlOf(media.path) });

      expect(await usedPathsOf(h.prisma, 'post', created.post.id)).toEqual([media.path]);
    });

    it('UUID 문자열 검사(§5.5 안전장치)는 글·작업본만 본다: 프로필 값에 든 UUID 로 삭제 보호가 달라지지 않는다', async () => {
      const media = await newImage();
      const mention = `https://example.com/${media.id}`;

      await saveProfile({ avatarUrl: mention });
      const response = await h.del(mediaPath(media.id));

      expect(response.status).toBe(NO_CONTENT);
    });
  });
});
