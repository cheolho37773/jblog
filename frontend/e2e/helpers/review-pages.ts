import {
  EMPTY_CATEGORY_SLUG,
  HIDDEN_TECH_SLUG,
  LONG_SLUG,
  PROJECT_FULL_SLUG,
  PROJECT_LONG_SLUG,
  PROJECT_MINIMAL_SLUG,
  UNUSED_TECH_SLUG,
} from '../fixtures/server';
import { FULL_SLUG } from './post';

// M2-11 규약 5 (+M4-06a: /projects 4곳, +M4-06b: 프로젝트 상세 3곳, +M4-07a: /about): 블로그·프로젝트 화면 검수(규칙 준수·axe)가 같이 쓰는 실제 페이지 목록.
export interface ReviewPage {
  name: string;
  path: string;
}

export const REVIEW_PAGES: readonly ReviewPage[] = [
  { name: 'Home', path: '/' },
  { name: '/blog', path: '/blog' },
  { name: '/blog 태그 필터', path: '/blog?tag=nextjs' },
  { name: '/blog 빈 카테고리(결과 없음)', path: `/blog?category=${EMPTY_CATEGORY_SLUG}` },
  { name: '/projects', path: '/projects' },
  { name: '/projects 기술 필터', path: '/projects?tech=typescript' },
  { name: '/projects 카드에 안 나오는 기술 필터', path: `/projects?tech=${HIDDEN_TECH_SLUG}` },
  { name: '/projects 빈 상태(결과 없음)', path: `/projects?tech=${UNUSED_TECH_SLUG}` },
  { name: '프로젝트 상세(모두 채운 것)', path: `/projects/${PROJECT_FULL_SLUG}` },
  { name: '프로젝트 상세(긴 제목·긴 기술 이름)', path: `/projects/${PROJECT_LONG_SLUG}` },
  { name: '프로젝트 상세(링크·본문·역할·날짜 없음)', path: `/projects/${PROJECT_MINIMAL_SLUG}` },
  { name: '/about (작성자 소개·기술·경력·연락처)', path: '/about' },
  { name: '상세(TOC 있는 긴 글)', path: `/blog/${LONG_SLUG}` },
  { name: '상세(코드 블록·캡션 있는 일반 글)', path: `/blog/${FULL_SLUG}` },
  { name: '/search 결과', path: `/search?q=${encodeURIComponent('캐시')}` },
  { name: '/search 결과 없음', path: `/search?q=${encodeURIComponent('없는검색어')}` },
  { name: '/search 짧은 검색어', path: `/search?q=${encodeURIComponent('캐')}` },
  { name: '404', path: '/nope' },
];
