import type { components } from '@/generated/api-types';
import { postAbsoluteUrl } from './post-url';

type PostSummaryDto = components['schemas']['PostSummaryDto'];

const SITE_TITLE = 'jblog';
const SITE_DESCRIPTION = '개발과 프로젝트를 기록하는 기술 블로그';
const FEED_LANGUAGE = 'ko';
const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

// XML 1.0이 허용하는 문자만 남긴다: \t \n \r, U+0020-U+D7FF, U+E000-U+FFFD, U+10000-U+10FFFF.
// 제어 문자·U+FFFE/FFFF·짝 없는 서로게이트가 하나라도 있으면 피드 전체가 파서 오류가 되어
// 리더가 피드를 읽지 못하므로, 글 한 편의 제목·요약 때문에 깨지지 않게 출력 경계에서 제거한다.
// `u` 플래그라야 짝 없는 서로게이트가 한 글자로 잡혀 제거된다(짝 있는 서로게이트는 한 코드 포인트로 유지).
const XML_FORBIDDEN_CHARS = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

export function stripXmlForbiddenChars(text: string): string {
  return text.replace(XML_FORBIDDEN_CHARS, '');
}

export function escapeXml(text: string): string {
  return stripXmlForbiddenChars(text).replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);
}

function element(name: string, text: string): string {
  return `<${name}>${escapeXml(text)}</${name}>`;
}

// 본문 전문은 넣지 않는다. 요약과 링크만 (접근 통제 04 §RSS).
function itemXml(post: PostSummaryDto, siteUrl: string): string {
  const url = postAbsoluteUrl(post.slug, siteUrl);
  const category = post.category ? element('category', post.category.name) : '';
  return [
    '<item>',
    element('title', post.title),
    element('link', url),
    `<guid isPermaLink="true">${escapeXml(url)}</guid>`,
    element('pubDate', new Date(post.publishedAt).toUTCString()),
    element('description', post.excerpt),
    category,
    '</item>',
  ].join('');
}

export function buildRssFeed(posts: PostSummaryDto[], siteUrl: string): string {
  const feedUrl = new URL('/feed.xml', siteUrl).toString();
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '<channel>',
    element('title', SITE_TITLE),
    element('link', new URL('/', siteUrl).toString()),
    element('description', SITE_DESCRIPTION),
    element('language', FEED_LANGUAGE),
    `<atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml"/>`,
    ...posts.map((post) => itemXml(post, siteUrl)),
    '</channel>',
    '</rss>',
  ].join('\n');
}
