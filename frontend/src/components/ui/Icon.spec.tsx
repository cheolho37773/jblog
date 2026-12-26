import { render, screen } from '@testing-library/react';
import { X as LucideX } from 'lucide-react';
import { siGithub, siX, siYoutube } from 'simple-icons';
import { describe, expect, it } from 'vitest';
import { Icon } from './Icon';

// name: lucide 아이콘 이름 또는 simple-icons 슬러그. label이 있으면 의미 아이콘, 없으면 장식.
describe('Icon', () => {
  it('lucide 이름으로 svg를 렌더한다', () => {
    const { container } = render(<Icon name="search" />);

    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('simple-icons 슬러그로 svg를 렌더한다', () => {
    const { container } = render(<Icon name="github" />);

    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('label이 없으면 장식이라 aria-hidden이고 이미지 역할로 노출되지 않는다', () => {
    const { container } = render(<Icon name="search" />);

    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('label이 있으면 그 이름을 가진 이미지로 보이고 숨겨지지 않는다', () => {
    const { container } = render(<Icon name="search" label="검색" />);

    expect(screen.getByRole('img', { name: '검색' })).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toHaveAttribute('aria-hidden', 'true');
  });

  it('색은 currentColor를 따른다 (lucide·simple-icons 모두)', () => {
    for (const name of ['search', 'github']) {
      const { container, unmount } = render(<Icon name={name} />);

      expect(container.innerHTML, name).toContain('currentColor');
      unmount();
    }
  });
});

// M4-07a ① 선작성 (규약 9): 소셜 아이콘. github·x·youtube는 simple-icons, website는 lucide Globe(이름 `globe`),
// linkedin은 두 라이브러리에 없어 Icon에 직접 그린 단색 "in" 모양(currentColor, 24 viewBox). 기존 이름의 모양은 그대로다.
describe('Icon: 소셜 아이콘 (M4-07a)', () => {
  it('globe는 lucide Globe로 그려진다(stroke 기반, currentColor)', () => {
    const { container } = render(<Icon name="globe" />);

    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('class') ?? '').toContain('lucide-globe');
    expect(container.innerHTML).toContain('currentColor');
  });

  it('linkedin은 직접 그린 단색 path 하나이고 24 viewBox·currentColor를 따른다', () => {
    const { container } = render(<Icon name="linkedin" />);

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.getAttribute('fill')).toBe('currentColor');
    const paths = svg.querySelectorAll('path');
    expect(paths.length).toBeGreaterThanOrEqual(1);
    for (const path of paths) expect(path.getAttribute('d') ?? '').not.toBe('');
  });

  it.each(['linkedin', 'globe'])('%s도 크기(size)를 따르고, 라벨이 없으면 장식이다', (name) => {
    const { container } = render(<Icon name={name} size={24} />);

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('24');
    expect(svg.getAttribute('height')).toBe('24');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it.each(['linkedin', 'globe'])('%s에 label을 주면 그 이름의 이미지다', (name) => {
    render(<Icon name={name} label="소셜" />);

    expect(screen.getByRole('img', { name: '소셜' })).toBeInTheDocument();
  });

  it('등록되지 않은 이름은 여전히 예외다', () => {
    expect(() => render(<Icon name="no-such-icon" />)).toThrow('등록되지 않은 아이콘');
  });
});

// 회귀: 기존 이름의 모양은 바뀌지 않는다(닫기 x는 lucide, github·youtube는 simple-icons 그대로).
describe('Icon: 기존 아이콘은 그대로 (M4-07a 회귀)', () => {
  it('x는 닫기(lucide X) 모양 그대로다', () => {
    const { container } = render(<Icon name="x" size={20} />);
    const { container: expected } = render(<LucideX size={20} aria-hidden="true" />);

    expect(container.querySelector('svg')!.innerHTML).toBe(
      expected.querySelector('svg')!.innerHTML,
    );
  });

  it.each([
    ['github', siGithub.path],
    ['youtube', siYoutube.path],
  ])('%s는 simple-icons 경로 그대로다', (name, path) => {
    const { container } = render(<Icon name={name} />);

    expect(container.querySelector('path')!.getAttribute('d')).toBe(path);
  });

  it('소셜 X용 아이콘이 있어도 닫기 x와 simple-icons의 X 경로를 서로 바꾸지 않는다', () => {
    const { container } = render(<Icon name="x" />);

    expect(container.innerHTML).not.toContain(siX.path);
  });
});
