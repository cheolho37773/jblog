import { render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';

/**
 * M4-07a ① 선작성: 작성자 소개 AuthorInfoBox (지시서 규약 6·7·8·14, UI §6.6).
 * - `data-testid="author-info"`. 이름은 nameAs(기본 h2, About에서는 h1)로 정한 제목, 직함, 소개문(bio, 줄바꿈 유지), 소셜 버튼.
 * - 아바타: 이미지가 있으면 이름을 alt로 가진 이미지, 없으면 이름 첫 글자. 소셜이 0개면 소셜 줄 생략.
 * - 소셜은 `.allow-select`(작성자 소개의 소셜만). 이름·직함·소개문은 보호 그대로.
 * 크기·간격·색은 E2E가 계산값으로 확인한다. 가정: 이름·직함·소개문의 글꼴 단계(text-b2·text-b5·text-b3)는 클래스 이름으로도 본다.
 */

type Profile = Pick<
  components['schemas']['ProfileDto'],
  'name' | 'title' | 'bio' | 'avatarUrl' | 'socialLinks'
>;
type BoxProps = { profile: Profile; nameAs?: 'h1' | 'h2'; className?: string };

const MODULE_PATH = './AuthorInfoBox';

async function renderBox(overrides: Partial<Profile> = {}, extra: Omit<BoxProps, 'profile'> = {}) {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    AuthorInfoBox?: ComponentType<BoxProps>;
  };
  if (!mod.AuthorInfoBox) throw new Error('AuthorInfoBox export가 없다');
  const Box = mod.AuthorInfoBox;
  return render(<Box profile={{ ...PROFILE, ...overrides }} {...extra} />);
}

const BIO = '첫째 줄 소개입니다.\n둘째 줄 소개입니다.\n\n셋째 문단입니다.';
const PROFILE: Profile = {
  name: 'Dummy Kim',
  title: 'Backend Developer',
  bio: BIO,
  avatarUrl: null,
  socialLinks: [
    { type: 'github', url: 'https://github.example.invalid/dummy' },
    { type: 'linkedin', url: 'https://linkedin.example.invalid/in/dummy' },
  ],
};

const root = () => screen.getByTestId('author-info');
const nameHeading = () => within(root()).getByRole('heading');
const bioElement = () =>
  within(root()).getByText((_, element) => element?.tagName === 'P' && element.textContent === BIO);
const hasClass = (element: Element, name: string) =>
  (element.getAttribute('class') ?? '').split(/\s+/).includes(name);

describe('AuthorInfoBox: 구성 (규약 6·7)', () => {
  it('이름은 기본 h2이고 직함·소개문이 있다', async () => {
    await renderBox();

    expect(
      within(root()).getByRole('heading', { level: 2, name: 'Dummy Kim' }),
    ).toBeInTheDocument();
    expect(within(root()).getByText('Backend Developer')).toBeInTheDocument();
    expect(bioElement()).toBeInTheDocument();
  });

  it('nameAs="h1"이면 이름이 h1이다(제목은 이름 하나뿐)', async () => {
    await renderBox({}, { nameAs: 'h1' });

    expect(
      within(root()).getByRole('heading', { level: 1, name: 'Dummy Kim' }),
    ).toBeInTheDocument();
    expect(within(root()).getAllByRole('heading')).toHaveLength(1);
  });

  it('nameAs="h2"를 주면 h2다', async () => {
    await renderBox({}, { nameAs: 'h2' });

    expect(nameHeading().tagName).toBe('H2');
  });

  it('className을 루트에 합친다', async () => {
    await renderBox({}, { className: 'dummy-extra-class' });

    expect(hasClass(root(), 'dummy-extra-class')).toBe(true);
  });

  it('루트는 bg-bg-subtle 배경이다 (UI §6.6)', async () => {
    await renderBox();

    expect(hasClass(root(), 'bg-bg-subtle')).toBe(true);
  });

  it('이름·직함·소개문은 UI §6.6 글꼴 단계 클래스를 쓴다(text-b2, text-b5+muted, text-b3)', async () => {
    await renderBox();

    expect(hasClass(nameHeading(), 'text-b2')).toBe(true);
    const title = within(root()).getByText('Backend Developer');
    expect(hasClass(title, 'text-b5')).toBe(true);
    expect(hasClass(title, 'text-muted')).toBe(true);
    expect(hasClass(bioElement(), 'text-b3')).toBe(true);
  });

  it('소개문은 줄바꿈을 그대로 보존하는 글자로 그려진다(문단·줄을 합치지 않는다)', async () => {
    await renderBox();

    expect(bioElement().textContent).toBe(BIO);
    expect(bioElement().querySelectorAll('br').length === 0).toBe(true);
    // 줄바꿈이 보이게 하는 방법은 CSS(white-space)다. 계산값은 E2E가 본다.
    expect(bioElement().getAttribute('class') ?? '').toMatch(/whitespace-pre/);
  });

  it('이름·직함·소개문은 HTML로 해석하지 않는다', async () => {
    await renderBox({ name: '<b>Dummy</b>', bio: '<i>소개</i>' });

    expect(within(root()).getByRole('heading').textContent).toBe('<b>Dummy</b>');
    expect(root().querySelector('b, i')).toBeNull();
  });
});

describe('AuthorInfoBox: 아바타', () => {
  it('아바타 이미지가 없으면 이름의 첫 글자를 보인다', async () => {
    await renderBox({ avatarUrl: null });

    const avatar = within(root()).getByRole('img', { name: 'Dummy Kim' });
    expect(avatar).toHaveTextContent('D');
    expect(root().querySelector('img')).toBeNull();
  });

  it('아바타 이미지가 있으면 이름을 alt로 가진 이미지다', async () => {
    await renderBox({ avatarUrl: '/uploads/dummy-avatar.png' });

    const image = within(root()).getByRole('img', { name: 'Dummy Kim' });
    expect(image.tagName).toBe('IMG');
    expect(image.getAttribute('src') ?? '').toContain('dummy-avatar.png');
  });

  it('아바타 크기는 64다', async () => {
    await renderBox({ avatarUrl: null });

    const avatar = within(root()).getByRole('img', { name: 'Dummy Kim' });
    expect(avatar).toHaveStyle({ width: '64px', height: '64px' });
  });
});

describe('AuthorInfoBox: 소셜 (규약 6·8·14)', () => {
  it('소셜 링크가 API 순서대로 있다', async () => {
    await renderBox();

    const list = within(root()).getByRole('list', { name: '소셜 링크' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(PROFILE.socialLinks.map((link) => link.url));
    expect(within(list).getByRole('link', { name: 'GitHub (새 탭)' })).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'LinkedIn (새 탭)' })).toBeInTheDocument();
  });

  it('소셜이 0개면 소셜 줄이 통째로 없다', async () => {
    await renderBox({ socialLinks: [] });

    expect(within(root()).queryByRole('list')).not.toBeInTheDocument();
    expect(within(root()).queryByRole('link')).not.toBeInTheDocument();
  });

  it('소셜 링크는 .allow-select 안에 있다(복사 방지 예외)', async () => {
    await renderBox();

    for (const link of within(root()).getAllByRole('link')) {
      expect(link.closest('.allow-select')).not.toBeNull();
    }
  });

  it('이름·직함·소개문은 .allow-select 밖이다(복사 방지 그대로)', async () => {
    await renderBox();

    expect(nameHeading().closest('.allow-select')).toBeNull();
    expect(within(root()).getByText('Backend Developer').closest('.allow-select')).toBeNull();
    expect(bioElement().closest('.allow-select')).toBeNull();
    expect(root().classList.contains('allow-select')).toBe(false);
  });
});
