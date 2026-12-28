/** 권장 구조의 제목 (프론트 §6.4, 지시서 M4-10b 규약 11). */
const SECTION_TITLES = [
  '개요',
  '해결한 문제',
  '기술 선택 이유',
  '내가 맡은 부분',
  '트러블슈팅',
  '성과',
  '회고',
];

/** 새 프로젝트의 본문 시작 값. */
export const PROJECT_CONTENT_TEMPLATE: string = SECTION_TITLES.map((title) => `## ${title}`).join(
  '\n\n',
);
