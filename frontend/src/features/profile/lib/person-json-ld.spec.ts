import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';
import { buildPersonJsonLd } from './person-json-ld';

const profile: components['schemas']['ProfileDto'] = {
  name: '홍길동',
  title: 'Backend Developer',
  headline: '머리말',
  intro: '인사말',
  bio: '첫 줄\n둘째 줄',
  email: 'dev@example.com',
  avatarUrl: '/uploads/avatar.webp',
  resumeUrl: '/uploads/docs/resume.pdf',
  socialLinks: [
    { type: 'github', url: 'https://github.com/example' },
    { type: 'website', url: 'https://example.com' },
  ],
};
const options = { siteUrl: 'https://blog.example.com', description: '첫 줄 둘째 줄' };

describe('buildPersonJsonLd', () => {
  it('이름·직함·소개·사진·소셜 주소를 절대 주소로 담는다', () => {
    expect(buildPersonJsonLd(profile, options)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: '홍길동',
      jobTitle: 'Backend Developer',
      description: '첫 줄 둘째 줄',
      url: 'https://blog.example.com/about',
      image: 'https://blog.example.com/uploads/avatar.webp',
      sameAs: ['https://github.com/example', 'https://example.com'],
    });
  });

  it('사진·소셜이 없으면 그 항목을 뺀다', () => {
    const person = buildPersonJsonLd({ ...profile, avatarUrl: null, socialLinks: [] }, options);

    expect(person).not.toHaveProperty('image');
    expect(person).not.toHaveProperty('sameAs');
  });

  it('이메일과 이력서 주소는 넣지 않는다', () => {
    const text = JSON.stringify(buildPersonJsonLd(profile, options));

    expect(text).not.toContain('dev@example.com');
    expect(text).not.toContain('resume');
  });
});
