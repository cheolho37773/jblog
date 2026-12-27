import type { TechStackScope } from './tech-stack-api';

/**
 * 기술스택 두 화면(About용·프로젝트용)의 차이를 한곳에 모았다 (지시서 M4-09c 규약 9·10).
 * 화면 부품은 scope를 직접 비교하지 않고 이 값만 읽는다.
 */
export type TechStackScopeView = {
  title: string;
  /** Home 노출 열·스위치·체크박스와 Home 로고 섹션 안내. About에만 있다. */
  showsHome: boolean;
  /** "프로젝트 수" 열과 삭제 확인의 프로젝트 문구. 프로젝트용에만 있다. */
  showsProjectCount: boolean;
  /** 표 위 안내 문구. Home 안내는 메뉴 설정 링크가 있어 화면이 따로 그린다. */
  guide?: string;
};

export const TECH_STACK_SCOPE_VIEWS: Record<TechStackScope, TechStackScopeView> = {
  ABOUT: { title: 'About 기술스택', showsHome: true, showsProjectCount: false },
  PROJECT: {
    title: '프로젝트 기술스택',
    showsHome: false,
    showsProjectCount: true,
    guide: '프로젝트에서 고르는 기술입니다. 카드·상세의 기술 표시와 목록 필터에 쓰입니다.',
  },
};
