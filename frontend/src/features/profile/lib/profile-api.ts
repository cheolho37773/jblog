import 'server-only';
import { cache } from 'react';
import type { components } from '@/generated/api-types';
import { createServerApi } from '@/lib/api/server';

type ProfileDto = components['schemas']['ProfileDto'];
type ExperienceDto = components['schemas']['ExperienceDto'];

const PROFILE_TAGS = ['profile'];
const EXPERIENCE_TAGS = ['experiences'];
const PROFILE_NOT_FOUND_STATUS = 404;
const PROFILE_NOT_FOUND_CODE = 'PROFILE_NOT_FOUND';

/** 프로필이 아직 없는 것(404 + 코드)만 "없음"이다. 그 밖의 실패를 없음으로 숨기면 오류를 못 보게 된다. */
function isProfileNotFound(result: { error?: unknown; response: { status: number } }): boolean {
  if (result.response.status !== PROFILE_NOT_FOUND_STATUS) return false;
  const error = result.error as { code?: unknown } | undefined;
  return error?.code === PROFILE_NOT_FOUND_CODE;
}

/**
 * 프로필 조회. 프로필 없음은 null이고 그 밖의 실패는 예외다.
 * 같은 요청 안에서 페이지와 generateMetadata가 나눠 쓰도록 cache로 한 번만 부른다.
 */
export const loadProfile = cache(async (): Promise<ProfileDto | null> => {
  const result = await createServerApi(PROFILE_TAGS).GET('/api/profile');
  if (result.data !== undefined) return result.data;
  if (isProfileNotFound(result)) return null;
  throw new Error('프로필 조회 실패');
});

/** 경력 조회(API 순서 그대로). 조회 실패를 빈 목록으로 바꾸지 않고 예외로 올린다. */
export const loadExperiences = cache(async (): Promise<ExperienceDto[]> => {
  const result = await createServerApi(EXPERIENCE_TAGS).GET('/api/experiences');
  if (result.data === undefined) throw new Error('경력 조회 실패');
  return result.data;
});
