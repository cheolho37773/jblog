import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { AdminIconButton, AdminIconLink } from './AdminIconButton';

// 구현 전에도 타입 검사가 통과하도록 download는 펼쳐서 넘긴다(선택 props download?: string, M4-U8a).
const DOWNLOAD = { download: 'photo.webp' };

// 기준: M4-U1 지시서 "AdminIconButtonProps"·"모양 규칙" 표.

describe('AdminIconButton', () => {
  it('label이 접근 가능한 이름이자 title(마우스 안내)이다', () => {
    render(<AdminIconButton label="첫 글 편집" icon={Pencil} />);

    const button = screen.getByRole('button', { name: '첫 글 편집' });
    expect(button).toHaveAttribute('title', '첫 글 편집');
    expect(button).toHaveAttribute('type', 'button');
  });

  it('아이콘은 19px 장식이다 (aria-hidden)', () => {
    render(<AdminIconButton label="첫 글 편집" icon={Pencil} />);
    const svg = screen.getByRole('button').querySelector('svg');

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '19');
  });

  it('text-muted이고 마우스를 올리면 admin-active 배경과 text-strong이 된다', () => {
    render(<AdminIconButton label="첫 글 편집" icon={Pencil} />);
    const className = screen.getByRole('button').className;

    expect(className).toMatch(/(?<![\w:-])text-muted\b/);
    expect(className).toMatch(/\bhover:bg-admin-active\b/);
    expect(className).toMatch(/\bhover:text-strong\b/);
  });

  it('클릭하면 onClick이 호출된다', async () => {
    const onClick = vi.fn();
    render(<AdminIconButton label="첫 글 편집" icon={Pencil} onClick={onClick} />);

    await userEvent.click(screen.getByRole('button', { name: '첫 글 편집' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disabled이면 클릭해도 onClick이 호출되지 않는다', async () => {
    const onClick = vi.fn();
    render(<AdminIconButton label="첫 글 편집" icon={Pencil} disabled onClick={onClick} />);

    const button = screen.getByRole('button', { name: '첫 글 편집' });
    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('AdminIconLink', () => {
  it('링크 역할로 label이 이름·title이고 href를 가진다', () => {
    render(<AdminIconLink label="첫 글 보기" icon={Pencil} href="/posts/first" />);

    const link = screen.getByRole('link', { name: '첫 글 보기' });
    expect(link).toHaveAttribute('href', '/posts/first');
    expect(link).toHaveAttribute('title', '첫 글 보기');
  });

  it('아이콘 버튼과 같은 모양 토큰을 쓴다', () => {
    render(<AdminIconLink label="첫 글 보기" icon={Pencil} href="/posts/first" />);
    const link = screen.getByRole('link');

    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(link.className).toMatch(/\bhover:bg-admin-active\b/);
    expect(link.className).toMatch(/\bhover:text-strong\b/);
  });

  it('className을 받는다', () => {
    render(<AdminIconLink label="첫 글 보기" icon={Pencil} href="/p" className="ml-auto" />);

    expect(screen.getByRole('link').className).toMatch(/\bml-auto\b/);
  });

  // M4-U8a: 파일 받기 링크. download를 주면 Next Link가 아니라 일반 <a download>다(페이지 이동이 아니라 파일을 받는다).
  it('download를 주면 <a download="…">로 그리고 href·이름·title·아이콘은 그대로다', () => {
    render(
      <AdminIconLink
        label="photo.png 다운로드"
        icon={Pencil}
        href="/uploads/2026/12/1-photo.webp"
        {...DOWNLOAD}
      />,
    );

    const link = screen.getByRole('link', { name: 'photo.png 다운로드' });
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('download', 'photo.webp');
    expect(link).toHaveAttribute('href', '/uploads/2026/12/1-photo.webp');
    expect(link).toHaveAttribute('title', 'photo.png 다운로드');
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(link.className).toMatch(/\bhover:bg-admin-active\b/);
  });

  it('download를 주지 않으면 download 속성이 없다', () => {
    render(<AdminIconLink label="첫 글 보기" icon={Pencil} href="/posts/first" />);

    expect(screen.getByRole('link', { name: '첫 글 보기' })).not.toHaveAttribute('download');
  });

  it('download가 있어도 className을 받는다', () => {
    render(
      <AdminIconLink
        label="받기"
        icon={Pencil}
        href="/uploads/a.webp"
        className="ml-auto"
        {...DOWNLOAD}
      />,
    );

    expect(screen.getByRole('link', { name: '받기' }).className).toMatch(/\bml-auto\b/);
  });
});
