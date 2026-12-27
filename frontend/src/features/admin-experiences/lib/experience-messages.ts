// 관리자 경력 화면의 안내 문구 (지시서 M4-09 규약 5~14). 여러 컴포넌트가 함께 쓴다.

export const MESSAGES = {
  pageGuide: 'About의 경력 섹션에 이 순서대로 보입니다.',
  loading: '경력 목록을 불러오고 있습니다…',
  loadFailed: '경력 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '경력이 없습니다.',
  noLogo: '로고 없음',
  orderOutdated: '그사이 경력 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  created: '경력을 추가했습니다.',
  saved: '경력을 저장했습니다.',
  deleted: '경력을 삭제했습니다.',
  badRequest: '입력한 내용을 확인해 주세요.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  gone: '이미 삭제된 경력입니다.',
  deleteFailed: '경력을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  logoEmpty: '로고를 넣지 않으면 공개 화면에 글자만 보입니다.',
  periodHelp: '공개 화면에는 연.월만 보입니다.',
} as const;

export const FORM_ERRORS = {
  company: '회사는 1~100자로 입력해 주세요.',
  role: '직함은 1~100자로 입력해 주세요.',
  description: '설명은 1~5000자로 입력해 주세요.',
  startedOn: '시작일을 입력해 주세요.',
  endedOnRequired: '종료일을 입력하거나 현재 진행 중을 선택해 주세요.',
  endedOnBeforeStart: '종료일은 시작일보다 빠를 수 없습니다.',
} as const;

export const DELETE_CONFIRM_TITLE = '경력을 삭제할까요?';

export const deleteConfirmDescription = (rowName: string): string =>
  `"${rowName}" 경력을 삭제합니다. 되돌릴 수 없습니다.`;

/** 같은 회사의 경력이 여러 개일 수 있어, 줄을 가리키는 이름에는 회사와 직함을 함께 쓴다(규약 3). */
export const rowName = (experience: { company: string; role: string }): string =>
  `${experience.company} ${experience.role}`;
