import { EMPTY_CATEGORY_SLUG, LONG_SLUG } from '../fixtures/server';
import { FULL_SLUG } from './post';

// M2-11 규약 5: 블로그 화면 검수(규칙 준수·axe)가 같이 쓰는 실제 페이지 목록.
export interface ReviewPage {
  name: string;
  path: string;
}

export const REVIEW_PAGES: readonly ReviewPage[] = [
  { name: 'Home', path: '/' },
  { name: '/blog', path: '/blog' },
  { name: '/blog 태그 필터', path: '/blog?tag=nextjs' },
  { name: '/blog 빈 카테고리(결과 없음)', path: `/blog?category=${EMPTY_CATEGORY_SLUG}` },
  { name: '상세(TOC 있는 긴 글)', path: `/blog/${LONG_SLUG}` },
  { name: '상세(코드 블록·캡션 있는 일반 글)', path: `/blog/${FULL_SLUG}` },
  { name: '/search 결과', path: `/search?q=${encodeURIComponent('캐시')}` },
  { name: '/search 결과 없음', path: `/search?q=${encodeURIComponent('없는검색어')}` },
  { name: '/search 짧은 검색어', path: `/search?q=${encodeURIComponent('캐')}` },
  { name: '404', path: '/nope' },
];
