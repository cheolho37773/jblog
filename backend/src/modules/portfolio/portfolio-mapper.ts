import type { Experience, Prisma, Profile, TechStack } from '../../generated/prisma/client';
import type {
  AdminExperienceDto,
  AdminProfileDto,
  AdminTechStackDto,
  ExperienceDto,
  ProfileDto,
  SocialLinkDto,
  TechStackDto,
} from './dto/portfolio-response.dto';

const DATE_ONLY_LENGTH = 'YYYY-MM-DD'.length;

// DB의 DATE는 UTC 자정으로 읽힌다. UTC 기준으로 잘라야 서버 시간대에 따라 하루가 밀리지 않는다(규약 P5).
export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, DATE_ONLY_LENGTH);
}

// 요청의 'YYYY-MM-DD'를 DATE 컬럼에 넣을 UTC 자정으로 바꾼다.
export function fromDateOnly(text: string): Date {
  return new Date(`${text}T00:00:00.000Z`);
}

// Profile.socialLinks는 JSON 컬럼이다. 항목마다 type·url만 꺼내 응답 형식을 고정한다.
function toSocialLinks(json: Prisma.JsonValue): SocialLinkDto[] {
  if (!Array.isArray(json)) return [];
  return json.map((item) => {
    const { type, url } = item as unknown as SocialLinkDto;
    return { type, url };
  });
}

export function toProfile(row: Profile): ProfileDto {
  return {
    name: row.name,
    title: row.title,
    headline: row.headline,
    intro: row.intro,
    bio: row.bio,
    avatarUrl: row.avatarUrl,
    resumeUrl: row.resumeUrl,
    email: row.email,
    socialLinks: toSocialLinks(row.socialLinks),
  };
}

export function toAdminProfile(row: Profile): AdminProfileDto {
  return { ...toProfile(row), updatedAt: row.updatedAt.toISOString() };
}

export function toTechStack(row: TechStack): TechStackDto {
  return { name: row.name, slug: row.slug, iconKey: row.iconKey, category: row.category };
}

export function toAdminTechStack(
  row: TechStack & { _count: { projects: number } },
): AdminTechStackDto {
  return {
    id: row.id,
    scope: row.scope,
    ...toTechStack(row),
    showOnHome: row.showOnHome,
    sortOrder: row.sortOrder,
    projectCount: row._count.projects,
  };
}

export function toExperience(row: Experience): ExperienceDto {
  return {
    id: row.id,
    company: row.company,
    role: row.role,
    logoUrl: row.logoUrl,
    startedOn: toDateOnly(row.startedOn),
    endedOn: row.endedOn === null ? null : toDateOnly(row.endedOn),
    description: row.description,
  };
}

export function toAdminExperience(row: Experience): AdminExperienceDto {
  return { ...toExperience(row), sortOrder: row.sortOrder };
}
