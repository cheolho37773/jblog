import { REVALIDATE_MAX_TAGS_PER_REQUEST } from './revalidate.constants';

// 태그를 web 수신 한도(요청 1번에 담는 태그 수) 이하 묶음으로 나눈다.
// outbox 저장(이벤트 1건 = 요청 1번)과 작업자 전송이 같은 기준을 쓰도록 한곳에 둔다(M3-17 Codex r1·r2).
export function splitTagsIntoRequests(tags: string[]): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < tags.length; start += REVALIDATE_MAX_TAGS_PER_REQUEST) {
    chunks.push(tags.slice(start, start + REVALIDATE_MAX_TAGS_PER_REQUEST));
  }
  return chunks;
}
