import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Footer } from './Footer';

/**
 * M4-07b ① 선작성: Footer에 프로필 값이 실제로 들어올 때의 글자 규칙 (지시서 동작 규약 5·9·11).
 * - 소개의 줄바꿈은 공백으로 이어 보인다(whitespace-pre* 없음). 긴 단어는 wrap-anywhere, 한글은 break-keep. 폭 280(max-w-70)은 그대로.
 * - 이메일은 기존처럼 break-all. 소개 글은 복사 방지 대상(.allow-select 밖), 이메일·GitHub만 예외.
 * - 값이 없을 때의 모양은 Footer.spec이 그대로 맡는다(프로필이 null이면 SiteChrome이 값을 넘기지 않는다).
 * 폭·간격·넘침은 E2E가 계산값으로 본다.
 */

const ABOUT = '첫째 줄 소개입니다.\n둘째 줄 소개입니다.';
const LONG_WORD = 'Supercalifragilisticexpialidocious'.repeat(3);
const EMAIL = 'hello@example.com';
const GITHUB_URL = 'https://github.com/example';

const footer = () => screen.getByRole('contentinfo');
const classesOf = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/);
const aboutParagraph = () =>
  within(footer()).getByText(
    (_, element) => element?.tagName === 'P' && element.textContent === ABOUT,
  );

describe('Footer 소개 글자 규칙 (규약 5)', () => {
  it('"About" 제목 아래에 소개 문단을 그린다', () => {
    render(<Footer about={ABOUT} />);

    expect(within(footer()).getByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(aboutParagraph()).toBeInTheDocument();
  });

  it('줄바꿈을 그대로 보여 주지 않는다(whitespace-pre 계열 클래스가 없다)', () => {
    render(<Footer about={ABOUT} />);

    expect(classesOf(aboutParagraph()).filter((name) => name.startsWith('whitespace-pre'))).toEqual(
      [],
    );
  });

  it('긴 단어는 칸(280)을 넘지 않게 wrap-anywhere이고 한글은 break-keep이다', () => {
    render(<Footer about={ABOUT} />);

    const names = classesOf(aboutParagraph());
    expect(names).toContain('wrap-anywhere');
    expect(names).toContain('break-keep');
  });

  it('소개 문단 폭 상한은 기존 280(max-w-70) 그대로다', () => {
    render(<Footer about={LONG_WORD} />);

    const paragraph = within(footer()).getByText(LONG_WORD);
    expect(classesOf(paragraph)).toContain('max-w-70');
  });

  it('소개 글은 복사 방지 대상이다(.allow-select 밖)', () => {
    render(<Footer about={ABOUT} contact={{ email: EMAIL, githubUrl: GITHUB_URL }} />);

    expect(aboutParagraph().closest('.allow-select')).toBeNull();
    expect(
      within(footer()).getByRole('heading', { name: 'About' }).closest('.allow-select'),
    ).toBeNull();
  });
});

describe('Footer 연락처 값 (규약 4·9)', () => {
  it('이메일은 break-all이고 이메일·GitHub만 .allow-select 안이다', () => {
    render(<Footer about={ABOUT} contact={{ email: EMAIL, githubUrl: GITHUB_URL }} />);

    const email = within(footer()).getByRole('link', { name: EMAIL });
    const github = within(footer()).getByRole('link', { name: 'GitHub' });
    expect(classesOf(email)).toContain('break-all');
    expect(email.closest('.allow-select')).not.toBeNull();
    expect(github.closest('.allow-select')).not.toBeNull();
    expect(
      within(footer()).getByRole('heading', { name: 'Contact Me' }).closest('.allow-select'),
    ).toBeNull();
  });

  it('GitHub 주소가 없으면 아이콘 없이 이메일만 보인다', () => {
    render(<Footer about={ABOUT} contact={{ email: EMAIL }} />);

    expect(within(footer()).getByRole('link', { name: EMAIL })).toBeInTheDocument();
    expect(within(footer()).queryByRole('link', { name: 'GitHub' })).toBeNull();
    expect(within(footer()).getByRole('button', { name: '주소 복사' })).toBeInTheDocument();
    const external = Array.from(footer().querySelectorAll('a[target="_blank"]'));
    expect(external).toHaveLength(0);
  });

  it('소개·이메일·GitHub가 함께 오면 소개 칸과 Contact Me 카드가 모두 있고 다른 소셜 링크는 없다', () => {
    render(<Footer about={ABOUT} contact={{ email: EMAIL, githubUrl: GITHUB_URL }} />);

    expect(within(footer()).getByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(within(footer()).getByRole('heading', { name: 'Contact Me' })).toBeInTheDocument();
    for (const name of [/^X/, /LinkedIn/, /YouTube/, /웹사이트/]) {
      expect(within(footer()).queryByRole('link', { name })).toBeNull();
    }
  });

  it('소개와 연락처를 모두 넘기지 않으면 지금 모양 그대로다(About 칸·Contact Me 카드 없음)', () => {
    render(<Footer />);

    expect(within(footer()).queryByRole('heading', { name: 'About' })).toBeNull();
    expect(within(footer()).queryByRole('heading', { name: 'Contact Me' })).toBeNull();
    expect(within(footer()).getByRole('heading', { name: 'Quick Link' })).toBeInTheDocument();
  });
});

describe('낡은 주석 정리 (규약 11)', () => {
  const read = (relative: string) => readFileSync(path.resolve(__dirname, relative), 'utf8');

  it('Footer.tsx에 "값은 API가 붙는 M2~M3에서 넘긴다"가 남아 있지 않다', () => {
    expect(read('./Footer.tsx')).not.toMatch(/API가 붙는 M2~M3|M2~M3에서 넘긴다/);
  });

  it('SiteChrome.tsx에 "소개·연락처는 M3에서 연결한다"가 남아 있지 않다', () => {
    expect(read('../../app/SiteChrome.tsx')).not.toMatch(/소개·연락처는 M3에서 연결한다/);
  });
});
