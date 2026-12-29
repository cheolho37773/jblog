// 관리자 카테고리 화면의 안내 문구 (지시서 M3-18 규약 4~12). 여러 컴포넌트가 함께 쓴다.

export const MESSAGES = {
  loading: '카테고리 목록을 불러오고 있습니다…',
  loadFailed: '카테고리 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  empty: '카테고리가 없습니다.',
  pageGuide: '공개 사이트에 이 순서대로 보입니다.',
  orderOutdated: '그사이 카테고리 목록이 바뀌어 최신 목록을 불러왔습니다. 다시 시도해 주세요.',
  orderFailed: '순서를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  turnedOn: '활성으로 바꿨습니다.',
  turnedOff: '비활성으로 바꿨습니다.',
  toggleFailed: '활성 상태를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  created: '카테고리를 만들었습니다.',
  saved: '카테고리를 저장했습니다.',
  deleted: '카테고리를 삭제했습니다.',
  nameTaken: '같은 이름의 카테고리가 있습니다.',
  slugTaken: '이미 쓰는 slug입니다.',
  saveFailed: '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  gone: '이미 삭제된 카테고리입니다.',
  deleteBadTarget: '삭제하지 못했습니다. 옮길 카테고리를 다시 골라 주세요.',
  deleteFailed: '카테고리를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  postsChanged: '그사이 글 수가 바뀌었습니다. 바뀐 수를 확인하고 다시 진행해 주세요.',
} as const;

export const DEACTIVATE_TITLE = '카테고리를 비활성으로 바꿀까요?';
export const deactivateDescription = (postCount: number) =>
  `글 ${postCount}개가 공개 사이트에서 숨겨집니다. 다시 켜면 돌아옵니다.`;

export const DELETE_CONFIRM_TITLE = '카테고리를 삭제할까요?';
export const deleteConfirmDescription = (name: string) =>
  `"${name}" 카테고리를 삭제합니다. 되돌릴 수 없습니다.`;

/** 이동 대상 목록·삭제 대상 표시에서 비활성 카테고리 이름 뒤에 붙인다. */
export const withInactiveMark = (category: { name: string; isActive: boolean }) =>
  category.isActive ? category.name : `${category.name} (비활성)`;
