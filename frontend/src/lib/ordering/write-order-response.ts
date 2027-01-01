import type { QueryClient, QueryKey } from '@tanstack/react-query';

type OrderResponse<Row> = {
  queryKey: QueryKey;
  /** 순서 요청을 보낼 때 캐시에 있던 목록. */
  sentWith: Row[] | undefined;
  /** 서버가 답한 목록(200의 새 순서, 409의 지금 목록). */
  next: Row[];
};

/**
 * 순서 응답을 목록 캐시에 쓴다. 요청을 보낸 뒤 캐시가 그대로일 때만 쓰고, 썼는지를 돌려준다. 응답이 늦는 사이
 * 편집·삭제·생성으로 캐시가 바뀌었다면 응답은 낡은 목록이라, 쓰면 끝난 변경을 되돌린다. 이때는 호출자가 다시 불러와야 한다.
 * 비교는 참조로 한다: react-query는 내용이 같은 재조회에서 기존 참조를 유지하므로 내용이 바뀐 경우에만 참조가 달라진다.
 */
export function writeOrderResponse<Row>(
  queryClient: QueryClient,
  { queryKey, sentWith, next }: OrderResponse<Row>,
): boolean {
  if (queryClient.getQueryData<Row[]>(queryKey) !== sentWith) return false;
  queryClient.setQueryData(queryKey, next);
  return true;
}
