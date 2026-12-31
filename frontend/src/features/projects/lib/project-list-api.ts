import 'server-only';
import { cache } from 'react';
import { createServerApi } from '@/lib/api/server';

const PROJECT_TAGS = ['projects'];
const TECH_STACK_TAGS = ['tech-stacks'];

// 조회 실패는 빈 값으로 바꾸지 않는다. 5xx·네트워크 오류는 createServerApi가 이미 던지고, 그 밖의 실패(4xx)도 여기서 던진다.
function requireData<T>(result: { data?: T }, what: string): T {
  if (result.data === undefined) throw new Error(`${what} 조회 실패`);
  return result.data;
}

// 한 요청 안에서 페이지와 generateMetadata가 같은 조회를 나눠 쓰도록 cache로 한 번만 부른다.
export const loadProjects = cache(async (tech?: string) => {
  const result = await createServerApi(PROJECT_TAGS).GET('/api/projects', {
    params: { query: tech ? { tech } : {} },
  });
  return requireData(result, '프로젝트 목록');
});

// 필터 칩은 프로젝트용 기술 목록으로 만든다. About용 목록과 이름·순서가 다를 수 있다(백엔드 §5.1-e).
export const loadTechStacks = cache(async () => {
  const result = await createServerApi(TECH_STACK_TAGS).GET('/api/tech-stacks', {
    params: { query: { scope: 'PROJECT' } },
  });
  return requireData(result, '기술 스택');
});
