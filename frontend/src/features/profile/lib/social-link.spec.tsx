import { describe, expect, it } from 'vitest';
import type { components } from '@/generated/api-types';
import { Icon } from '@/components/ui/Icon';
import { render } from '@testing-library/react';

/**
 * M4-07a ① 선작성: describeSocialLink (지시서 규약 8·9).
 * 소셜 종류마다 접근 가능한 이름(label)과 Icon 이름(icon)을 정한다.
 * label은 "GitHub"·"LinkedIn"·"X"·"YouTube"·"웹사이트"(" (새 탭)"은 링크가 붙인다). icon은 Icon이 실제로 그릴 수 있는 이름이어야 한다.
 * `x`는 닫기(lucide `x`)와 이름이 겹치므로 소셜용 icon은 'x'가 아니다.
 */

type SocialType = components['schemas']['SocialLinkDto']['type'];
type Described = { label: string; icon: string };

const MODULE_PATH = './social-link';
async function describeOf(type: SocialType): Promise<Described> {
  const mod = (await import(/* @vite-ignore */ MODULE_PATH)) as {
    describeSocialLink?: (type: SocialType) => Described;
  };
  if (!mod.describeSocialLink) throw new Error('describeSocialLink export가 없다');
  return mod.describeSocialLink(type);
}

const LABELS: [SocialType, string][] = [
  ['github', 'GitHub'],
  ['linkedin', 'LinkedIn'],
  ['x', 'X'],
  ['youtube', 'YouTube'],
  ['website', '웹사이트'],
];
const TYPES = LABELS.map(([type]) => type);

describe('describeSocialLink', () => {
  it.each(LABELS)('%s의 이름은 "%s"이다', async (type, label) => {
    expect((await describeOf(type)).label).toBe(label);
  });

  it.each(TYPES)(
    '%s의 아이콘 이름은 Icon이 그릴 수 있다(등록되지 않은 이름이면 Icon이 던진다)',
    async (type) => {
      const { icon } = await describeOf(type);

      expect(icon).not.toBe('');
      const { container } = render(<Icon name={icon} />);
      expect(container.querySelector('svg')).not.toBeNull();
    },
  );

  it('소셜 X의 아이콘은 닫기 아이콘(lucide x)과 다른 이름이다', async () => {
    const social = (await describeOf('x')).icon;

    expect(social).not.toBe('x');
    const { container: closeIcon } = render(<Icon name="x" />);
    const { container: socialIcon } = render(<Icon name={social} />);
    const pathOf = (root: HTMLElement) => root.querySelector('svg')!.innerHTML;
    expect(pathOf(socialIcon)).not.toBe(pathOf(closeIcon));
  });

  it('종류마다 아이콘 이름이 겹치지 않는다', async () => {
    const icons = await Promise.all(TYPES.map(async (type) => (await describeOf(type)).icon));

    expect(new Set(icons).size).toBe(TYPES.length);
  });

  it('이름 라벨은 종류마다 다르다', async () => {
    const labels = await Promise.all(TYPES.map(async (type) => (await describeOf(type)).label));

    expect(new Set(labels).size).toBe(TYPES.length);
  });
});
