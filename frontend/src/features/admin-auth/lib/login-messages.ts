// OAuth 콜백 실패 코드별 문구 (백엔드 콜백 리다이렉트 /admin/login?error=…, 지시서 M3-10 규약 5).
const NOT_ALLOWED_MESSAGE = '허용되지 않은 계정입니다.';
const FAILED_MESSAGE = '로그인에 실패했습니다. 다시 시도해 주세요.';

const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  not_allowed: NOT_ALLOWED_MESSAGE,
  failed: FAILED_MESSAGE,
};

/** 코드별 문구. 모르는 코드도 실패로 보여 준다(어느 경우든 조용한 refresh는 하지 않는다). */
export function loginErrorMessage(code: string): string {
  return LOGIN_ERROR_MESSAGES[code] ?? FAILED_MESSAGE;
}
