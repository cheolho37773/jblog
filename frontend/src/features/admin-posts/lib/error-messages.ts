import { PostApiError } from './post-api';

// 관리자 글 화면의 실패 안내 (지시서 M3-11 규약 2-a·5·9). 409는 다른 곳에서 바뀐 것이므로 새로고침을 안내하고
// 자동 재시도·덮어쓰기는 하지 않는다. 에디터는 409 본문에 서버 상태(latest)가 있으면 이 문구 대신 충돌 확인창을 연다
// (M3-12b1). 서버 메시지는 그대로 보이지 않는다(내부 표현일 수 있다).

// 다른 곳에서 글이 비공개·공개되어 요청한 동작의 전제(발행·예약 상태)가 깨졌다(M3-12b2 규약 3).
const STATE_CHANGED_MESSAGE = '글 상태가 바뀌었습니다. 새로고침해 최신 상태를 확인하세요.';

const CONFLICT_MESSAGES: Record<string, string> = {
  DRAFT_BASE_OUTDATED: '작업본을 만든 뒤 공개본이 바뀌었습니다. 새로고침해 최신 내용을 확인하세요.',
  DRAFT_REPLACED:
    '다른 곳에서 작업본이 폐기되거나 새로 만들어졌습니다. 새로고침해 최신 내용을 확인하세요.',
  DRAFT_EXISTS: '다른 곳에서 이미 작업본을 만들었습니다. 새로고침해 최신 내용을 확인하세요.',
  POST_NOT_PUBLISHED: STATE_CHANGED_MESSAGE,
  POST_NOT_SCHEDULED: STATE_CHANGED_MESSAGE,
};
const DEFAULT_CONFLICT_MESSAGE =
  '다른 곳에서 글이 바뀌었습니다. 새로고침해 최신 내용을 확인하세요.';

const STATUS_MESSAGES: Record<number, string> = {
  400: '입력 내용을 확인해 주세요. 형식에 맞지 않는 값이 있습니다.',
  404: '글을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.',
  // 본문 한도 1MB(판정 5, 백엔드 §9). 서버 저장이 다음 변경 때 다시 시도되므로 줄이도록 안내한다.
  413: '글이 너무 깁니다. 본문을 줄여 주세요.',
};

const NETWORK_MESSAGE = '서버에 연결하지 못했습니다. 네트워크 상태를 확인해 주세요.';
const SERVER_MESSAGE = '서버 오류로 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const HTTP_BAD_REQUEST = 400;

/**
 * 즉시 반영 필드(Featured·주소·예약 시각) 요청이 공개본 버전 충돌로 거부되어, 화면 값을 서버의 최신 값으로 맞췄을 때의 안내
 * (M3-12b2 규약 3). 자동으로 다시 보내지 않으므로 사용자가 다시 시도한다.
 */
export const INSTANT_CONFLICT_MESSAGE =
  '다른 곳에서 공개본이 바뀌어 최신 값으로 바꿨습니다. 다시 시도해 주세요.';

export function failureMessage(error: unknown): string {
  if (!(error instanceof PostApiError)) return NETWORK_MESSAGE;
  if (error.isConflict) return CONFLICT_MESSAGES[error.code ?? ''] ?? DEFAULT_CONFLICT_MESSAGE;
  return STATUS_MESSAGES[error.status] ?? SERVER_MESSAGE;
}

/** 로그인 페이지로 이동 중이라 화면에 알릴 필요가 없는 실패인가(adminApi가 이미 이동시킨다). */
export const isSignedOutFailure = (error: unknown) =>
  error instanceof PostApiError && error.isSignedOut;

export const isConflictFailure = (error: unknown) =>
  error instanceof PostApiError && error.isConflict;

/** 서버가 입력 형식을 거부했는가(400 VALIDATION_FAILED 등). */
export const isBadRequestFailure = (error: unknown): error is PostApiError =>
  error instanceof PostApiError && error.status === HTTP_BAD_REQUEST;
