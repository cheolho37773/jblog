import type { QueryClient } from '@tanstack/react-query';
import {
  PROJECT_LIST_QUERY_KEY,
  type AdminProject,
  type AdminProjectListItem,
} from './project-api';

// 변경 성공 응답을 목록 캐시에 먼저 반영한다 (지시서 M4-10b 규약 7·27). 뒤따르는 목록 재조회(GET)가 늦어도 표가 낡은 값을
// 보이지 않아, 지운 줄을 또 지우거나(404) 새 줄을 모른 채 순서를 옮기는(409) 일이 없다. 캐시에 목록이 없으면 만들지 않는다.

/** 상세에서 목록 한 줄이 쓰는 필드만 뽑는다(본문 등은 목록 캐시에 두지 않는다). */
function toListItem(project: AdminProject): AdminProjectListItem {
  const { id, slug, title, summary, thumbnailUrl } = project;
  const { isPublished, isFeatured, sortOrder, updatedAt } = project;
  return {
    id,
    slug,
    title,
    summary,
    thumbnailUrl,
    isPublished,
    isFeatured,
    sortOrder,
    updatedAt,
  };
}

function changeList(
  queryClient: QueryClient,
  change: (list: AdminProjectListItem[]) => AdminProjectListItem[],
) {
  queryClient.setQueryData<AdminProjectListItem[] | undefined>(
    PROJECT_LIST_QUERY_KEY,
    (list) => list && change(list),
  );
}

export const refreshProjectList = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: PROJECT_LIST_QUERY_KEY });

/** 서버도 새 프로젝트를 끝 순서에 넣는다. 이미 있으면(재조회가 먼저 온 경우) 더하지 않는다. */
export function addToProjectList(queryClient: QueryClient, created: AdminProject) {
  changeList(queryClient, (list) =>
    list.some((item) => item.id === created.id) ? list : [...list, toListItem(created)],
  );
}

export function replaceInProjectList(queryClient: QueryClient, updated: AdminProject) {
  changeList(queryClient, (list) =>
    list.map((item) => (item.id === updated.id ? toListItem(updated) : item)),
  );
}

export function removeFromProjectList(queryClient: QueryClient, id: number) {
  changeList(queryClient, (list) => list.filter((item) => item.id !== id));
}
