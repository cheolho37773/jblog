import type { QueryClient } from '@tanstack/react-query';
import { SITE_SETTINGS_QUERY_KEY, type SiteSettings } from './site-settings-api';

/**
 * 저장 응답에서 "그 요청이 바꾼 필드"만 캐시에 합친다.
 * 응답은 전체 설정이라, 저장을 겹쳐 보냈을 때 먼저 보낸 요청의 응답이 늦게 오면 다른 필드가 옛 값으로 돌아간다.
 * 진행 중인 조회는 먼저 취소한다. 늦게 도착한 옛 조회 결과가 방금 반영한 값을 되돌리면 안 된다.
 */
export async function mergeChangedField<K extends keyof SiteSettings>(
  queryClient: QueryClient,
  key: K,
  updated: SiteSettings,
): Promise<void> {
  await queryClient.cancelQueries({ queryKey: SITE_SETTINGS_QUERY_KEY });
  queryClient.setQueryData<SiteSettings>(SITE_SETTINGS_QUERY_KEY, (current) =>
    current === undefined ? updated : { ...current, [key]: updated[key] },
  );
}
