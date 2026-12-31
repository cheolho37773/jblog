import { AdminProfileApiError } from './profile-api';

// 관리자 프로필 화면 안내 문구 (지시서 M4-08b 규약 2·3·6·10·11·13·15·16).
export const MESSAGES = {
  loading: '프로필을 불러오고 있습니다…',
  loadFailed: '프로필을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  notEntered: '아직 프로필이 없습니다. 저장하면 공개 화면에 표시됩니다.',
  pageGuide: '입력하는 동안 Home 소개 영역의 모습을 미리 볼 수 있습니다.',
  headlineHelp: '**글자**처럼 별표 두 개로 감싸면 강조됩니다. 줄바꿈도 그대로 보입니다.',
  introHelp: 'Home과 About의 Hero, Footer 소개에 보입니다.',
  bioHelp: 'About 본문과 글 하단 작성자 소개에 보입니다.',
  avatarEmpty: '이미지를 넣지 않으면 이름 첫 글자가 보입니다.',
  resumeHelp:
    '10MB 이하 PDF를 올리거나 외부 주소를 입력하세요. 비우면 공개 화면에 이력서 링크가 보이지 않습니다.',
  socialLimit: '소셜 링크는 10개까지 넣을 수 있습니다.',
  unchanged: '바뀐 내용이 없습니다.',
  saved: '프로필을 저장했습니다.',
  saveBadRequest: '입력한 내용을 확인해 주세요.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  pdfUploaded: 'PDF를 올렸습니다. 저장해야 공개 화면에 반영됩니다.',
} as const;

const HTTP_BAD_REQUEST = 400;

/** 저장 실패의 안내 문구. 로그인 페이지로 이동 중(401)이면 안내하지 않는다(null). */
export function saveErrorMessage(error: unknown): string | null {
  if (!(error instanceof AdminProfileApiError)) return MESSAGES.saveFailed;
  if (error.isSignedOut) return null;
  return error.status === HTTP_BAD_REQUEST ? MESSAGES.saveBadRequest : MESSAGES.saveFailed;
}

/** Home 소개 영역 미리보기에서 값이 비었을 때의 안내 (지시서 M4-U8b 규약 9). */
export const PREVIEW_EMPTY = {
  headline: '헤드라인을 입력하면 여기에 보입니다.',
  intro: '소개문을 입력하면 여기에 보입니다.',
} as const;
