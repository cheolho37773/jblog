// 검색 로봇과 링크 미리보기는 사람이 읽은 것이 아니라서 조회수로 세지 않는다(백엔드 §5.2).
const BOT_USER_AGENT = /bot|crawler|spider|preview/i;

export function isBotUserAgent(userAgent: string): boolean {
  return BOT_USER_AGENT.test(userAgent);
}
