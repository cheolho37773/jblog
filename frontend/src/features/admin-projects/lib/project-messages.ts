// 관리자 프로젝트 화면의 안내 문구 (지시서 M4-10b 동작 규약). 여러 컴포넌트가 함께 쓴다.

export const LIST_MESSAGES = {
  pageGuide: '공개한 프로젝트가 Projects 페이지에 이 순서대로 보입니다.',
  loading: '프로젝트 목록을 불러오고 있습니다…',
  loadFailed: '프로젝트 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '프로젝트가 없습니다.',
  noThumbnail: '썸네일 없음',
  orderOutdated: '그사이 프로젝트 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  deleted: '프로젝트를 삭제했습니다.',
  gone: '이미 삭제된 프로젝트입니다.',
  deleteFailed: '프로젝트를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

export const DELETE_CONFIRM_TITLE = '프로젝트를 삭제할까요?';
const PUBLISHED_DELETE_NOTICE = '공개 화면에서도 사라집니다. ';

export const deleteConfirmDescription = (project: { title: string; isPublished: boolean }) =>
  `${project.isPublished ? PUBLISHED_DELETE_NOTICE : ''}"${project.title}" 프로젝트를 삭제합니다. 되돌릴 수 없습니다.`;

export const EDITOR_MESSAGES = {
  loading: '프로젝트를 불러오고 있습니다…',
  loadFailed: '프로젝트를 불러오지 못했습니다. 새로고침해 주세요.',
  missing: '프로젝트를 찾을 수 없습니다.',
  saving: '저장 중…',
  unsaved: '저장되지 않은 변경이 있습니다',
  unchanged: '바뀐 내용이 없습니다.',
  created: '프로젝트를 추가했습니다.',
  saved: '프로젝트를 저장했습니다.',
  badRequest: '입력한 내용을 확인해 주세요.',
  goneOnSave: '이미 삭제된 프로젝트입니다. 필요한 내용을 복사해 두세요.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  uploadPending: '이미지 업로드가 끝나면 저장할 수 있습니다.',
} as const;

export const SLUG_CONFIRM = {
  title: '주소를 바꿀까요?',
  description: '이전 주소는 더 이상 열리지 않습니다.',
} as const;

export const LEAVE_CONFIRM = {
  title: '저장하지 않고 나갈까요?',
  description: '저장하지 않은 변경이 사라집니다.',
} as const;

export const FIELD_HELP = {
  featured: 'Home의 대표 프로젝트에 앞에서부터 4개까지 보입니다.',
  slug: '/projects/ 뒤에 붙습니다.',
  slugNew: '/projects/ 뒤에 붙습니다. 비우면 제목으로 만듭니다.',
  thumbnailEmpty: '공개하려면 썸네일이 필요합니다.',
  endedOn: '비우면 진행 중으로 보입니다. 시작일도 비우면 기간을 보이지 않습니다.',
} as const;

export const summaryHelp = (length: number, max: number): string =>
  `카드에 보이는 문장입니다. ${length}/${max}`;

export const TECH_MESSAGES = {
  help: '카드에는 앞 3개만 보입니다.',
  limit: '20개까지 고를 수 있습니다.',
  empty: '등록한 프로젝트 기술스택이 없습니다.',
  loadFailed: '기술스택을 불러오지 못했습니다.',
  deleted: '삭제된 기술',
} as const;

export const FORM_ERRORS = {
  title: '제목은 1~200자로 입력해 주세요.',
  summary: '한 줄 요약은 1~60자로 입력해 주세요.',
  contentMd: '본문은 200,000자 이하로 입력해 주세요.',
  slug: '주소는 영문 소문자, 숫자, -로 100자까지 입력해 주세요.',
  slugTaken: '다른 프로젝트가 쓰는 주소입니다.',
  thumbnailRequired: '공개하려면 썸네일을 넣어 주세요.',
  date: '날짜를 확인해 주세요.',
  endedOnBeforeStart: '종료일은 시작일보다 빠를 수 없습니다.',
  role: '역할은 100자 이하로 입력해 주세요.',
  link: 'http:// 또는 https://로 시작하는 주소를 입력해 주세요.',
} as const;
