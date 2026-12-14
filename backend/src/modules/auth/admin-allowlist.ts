/**
 * 허용 목록 판정(접근 통제 04 §1.2). 관리자는 ADMIN_GITHUB_ID 하나뿐이다.
 * 로그인 뒤에도 매 요청·refresh마다 다시 보므로, 목록에서 빠진 계정은 남은 토큰으로도 들어오지 못한다.
 */
export function isAllowlistedGithubId(githubId: bigint, adminGithubId: string): boolean {
  return githubId.toString() === adminGithubId;
}
