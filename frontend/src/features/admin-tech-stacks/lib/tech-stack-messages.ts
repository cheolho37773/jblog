// 관리자 기술스택 화면의 안내 문구 (지시서 M4-08a 규약 5~16). 여러 컴포넌트가 함께 쓴다.

export const MESSAGES = {
  loading: '기술스택 목록을 불러오고 있습니다…',
  loadFailed: '기술스택 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '기술스택이 없습니다.',
  orderOutdated: '그사이 기술스택 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  shownOnHome: 'Home에 보이도록 바꿨습니다.',
  hiddenFromHome: 'Home에서 숨겼습니다.',
  homeToggleFailed: 'Home 노출을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  created: '기술을 추가했습니다.',
  saved: '기술을 저장했습니다.',
  deleted: '기술을 삭제했습니다.',
  nameTaken: '같은 이름의 기술이 있습니다.',
  slugTaken: '이미 쓰는 slug입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  gone: '이미 삭제된 기술입니다.',
  deleteFailed: '기술을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  noLogo: '로고 없음',
  noMatchingLogo: '맞는 로고가 없습니다. 이대로 저장하면 공개 화면에는 이름이 글자로 보입니다.',
  searchUnauthorized: '로그인이 만료되어 로고를 찾지 못했습니다. 새로고침해 다시 로그인해 주세요.',
  searchFailed: '로고를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

/** 맞는 로고가 없는 기술은 slug 뒤에 이 사실을 덧붙인다. */
export const slugWithoutLogo = (slug: string): string => `${slug} · ${MESSAGES.noLogo}`;

export const DELETE_CONFIRM_TITLE = '기술을 삭제할까요?';

/** 연결된 프로젝트가 있으면 설명 앞에 어떤 영향이 있는지 먼저 알린다. */
export function deleteConfirmDescription(name: string, projectCount: number): string {
  const base = `"${name}" 기술을 삭제합니다. 되돌릴 수 없습니다.`;
  if (projectCount === 0) return base;
  return `프로젝트 ${projectCount}개에서 이 기술 표시가 빠집니다. ${base}`;
}
