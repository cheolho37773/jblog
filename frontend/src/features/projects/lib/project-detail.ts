import type { components } from '@/generated/api-types';

type InternalProjectDto = components['schemas']['InternalProjectDto'];
type InternalProjectDetailDto = components['schemas']['InternalProjectDetailDto'];

export type ProjectDetail = InternalProjectDetailDto;

/** openapi-fetch 결과 중 분기에 필요한 부분만 받는다(순수 함수로 단위 테스트하려고). */
export type ProjectDetailResult = {
  data?: InternalProjectDto;
  response: { status: number };
};

export type ProjectDetailOutcome =
  { kind: 'found'; project: ProjectDetail } | { kind: 'not-found' };

const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;

/**
 * 내부 API 응답을 프로젝트·없음으로 나눈다. 없음·비공개·이전 slug는 모두 404다.
 * 401(키 문제)·그 밖의 4xx·5xx·빈 본문은 404로 바꾸지 않고 던진다. 키 문제를 "없는 프로젝트"로 숨기면 운영 장애를 놓친다.
 */
export function resolveProjectDetail(result: ProjectDetailResult): ProjectDetailOutcome {
  const { status } = result.response;
  if (status === HTTP_NOT_FOUND) return { kind: 'not-found' };
  const project = result.data?.project;
  if (status !== HTTP_OK || !project) throw new Error(`프로젝트 상세 조회 실패: ${status}`);
  return { kind: 'found', project };
}
