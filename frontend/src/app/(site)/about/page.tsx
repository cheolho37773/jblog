import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Container } from '@/components/layout/Container';
import { AuthorInfoBox } from '@/features/profile/components/AuthorInfoBox';
import { ContactSection } from '@/features/profile/components/ContactSection';
import { ExperienceSection } from '@/features/profile/components/ExperienceSection';
import { TechLogoRow } from '@/features/profile/components/TechLogoRow';
import {
  loadAboutTechStacks,
  loadExperiences,
  loadProfile,
} from '@/features/profile/lib/profile-api';
import { buildPersonJsonLd } from '@/features/profile/lib/person-json-ld';
import { env } from '@/lib/env';
import { JsonLdScript } from '@/lib/metadata/JsonLdScript';
import { buildShareMetadata } from '@/lib/metadata/share-metadata';

const TITLE = 'About';
const ABOUT_PATH = '/about';
const DESCRIPTION_MAX_LENGTH = 160;
const LINE_BREAKS = /[\r\n]+/g;

/** 프로필이 없으면 /about도 없다(404). 페이지와 메타데이터가 같은 규칙을 쓰도록 한 곳에 둔다. */
async function requireProfile() {
  const profile = await loadProfile();
  if (!profile) notFound();
  return profile;
}

/** 검색 결과·공유 카드에 한 줄로 보이도록 줄바꿈을 공백 하나로 바꾸고 앞 160자만 쓴다. */
function toDescription(bio: string): string {
  return bio.replace(LINE_BREAKS, ' ').slice(0, DESCRIPTION_MAX_LENGTH);
}

export async function generateMetadata(): Promise<Metadata> {
  const profile = await requireProfile();
  const description = toDescription(profile.bio);
  return {
    title: TITLE,
    description,
    alternates: { canonical: new URL(ABOUT_PATH, env.public.NEXT_PUBLIC_SITE_URL) },
    ...buildShareMetadata({ title: TITLE, description, path: ABOUT_PATH }),
  };
}

/**
 * About (UI §7.5): 작성자 소개 → 기술 로고 → 경력 → 연락처. 이름이 페이지의 h1이다.
 * 기술·경력이 0개면 그 섹션만 빠지고, 프로필이 없으면 404다. 연락처만 화면 전체 폭 배경이라 Container 밖에 둔다.
 */
export default async function AboutPage() {
  // 요청 시 렌더: 빌드(백엔드 없음)에서 조회하지 않게 한다 (프론트엔드 §4 "빌드와 데이터").
  await connection();
  // 서로 기다리지 않게 함께 시작한다. 하나라도 실패하면 오류 화면이다(빈 섹션으로 숨기지 않는다).
  const [profile, techStacks, experiences] = await Promise.all([
    requireProfile(),
    loadAboutTechStacks(),
    loadExperiences(),
  ]);

  const person = buildPersonJsonLd(profile, {
    siteUrl: env.public.NEXT_PUBLIC_SITE_URL,
    description: toDescription(profile.bio),
  });

  return (
    <>
      <JsonLdScript value={person} />
      <Container className="flex flex-col gap-10 pt-8 pb-10 tablet:gap-20 tablet:pb-20">
        <AuthorInfoBox profile={profile} nameAs="h1" />
        <TechLogoRow items={techStacks} />
        <ExperienceSection items={experiences} />
      </Container>
      <ContactSection profile={profile} />
    </>
  );
}
