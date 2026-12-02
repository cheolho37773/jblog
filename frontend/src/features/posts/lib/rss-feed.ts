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

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);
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
