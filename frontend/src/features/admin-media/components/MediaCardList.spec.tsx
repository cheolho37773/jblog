import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formatDateTime } from '@/lib/format-date-time';
import type { MediaListItem } from '@/lib/media/media-api';
import { documentNamed, imageNamed } from '../../../../test/admin/media-library-harness';

/**
 * M4-U8a ① 선작성: 미디어 카드 목록 MediaCardList (지시서 "테스트 대상 인터페이스"·규약 2·3·13).
 * props: { items, isDeleting, onOpen, onCopy, onDelete }. 표(MediaTable)를 대신한다.
 * 요청·확인창·포커스는 MediaLibrary 스펙이 본다. 여기서는 구조·이름·콜백만 본다. 폭·색은 E2E가 본다.
 */

type Props = {
  items: MediaListItem[];
  isDeleting: (item: MediaListItem) => boolean;
  onOpen: (item: MediaListItem) => void;
  onCopy: (item: MediaListItem) => void;
  onDelete: (item: MediaListItem) => void;
};

async function loadList(): Promise<ComponentType<Props>> {
  const path = './MediaCardList';
  return ((await import(/* @vite-ignore */ path)) as { MediaCardList: ComponentType<Props> })
    .MediaCardList;
}

const PHOTO = imageNamed('photo.JPG', {
  url: '/uploads/2026/12/3-photo.webp',
  sizeBytes: 2048,
  usageCount: 0,
});
const USED = imageNamed('used.png', { url: '/uploads/2026/12/4-used.webp', usageCount: 3 });
const RESUME = documentNamed('resume.pdf', {
  url: '/uploads/2026/12/5-resume.pdf',
  sizeBytes: 2.5 * 1024 * 1024,
  usageCount: 1,
});

async function draw(props: Partial<Props> = {}) {
  const MediaCardList = await loadList();
  const handlers = { onOpen: vi.fn(), onCopy: vi.fn(), onDelete: vi.fn() };
  render(
    <MediaCardList
      items={[PHOTO, USED, RESUME]}
      isDeleting={() => false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const cardOf = (name: string) =>
  screen.getByRole('heading', { level: 2, name }).closest('li') as HTMLElement;
const firstArg = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls[0]?.[0];

describe('구조', () => {
  it('ul "미디어 목록" 안에 파일마다 li가 하나이고 받은 순서 그대로다', async () => {
    await draw();

    const list = screen.getByRole('list', { name: '미디어 목록' });
    expect(list.tagName).toBe('UL');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => within(li).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'photo.JPG',
      'used.png',
      'resume.pdf',
    ]);
  });

  it('카드마다 "<이름> 다운로드" 링크와 "<이름> 주소 복사"·"<이름> 삭제" 버튼이 그 카드 안에 있다', async () => {
    await draw();

    for (const name of ['photo.JPG', 'used.png', 'resume.pdf']) {
      const card = cardOf(name);
      expect(within(card).getByRole('link', { name: `${name} 다운로드` })).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: `${name} 주소 복사` })).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: `${name} 삭제` })).toBeInTheDocument();
    }
  });
});

describe('이미지 카드', () => {
  it('미리보기 버튼 "<이름> 크게 보기" 안에 alt="" loading="lazy" 이미지가 있다', async () => {
    await draw();

    const open = within(cardOf('photo.JPG')).getByRole('button', { name: 'photo.JPG 크게 보기' });
    const image = open.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('alt', '');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('src', PHOTO.url);
  });

  it('"가로 × 세로 · 크기 · 올린 날짜"를 한 줄로 보인다', async () => {
    await draw();

    expect(cardOf('photo.JPG').textContent).toContain(
      `640 × 480 · 2.0 KB · ${formatDateTime(PHOTO.createdAt)}`,
    );
  });

  it('이미지를 불러오지 못하면 이미지 대신 같은 칸에 ImageOff 아이콘을 보인다', async () => {
    await draw();
    const card = cardOf('photo.JPG');
    expect(card.querySelector('svg.lucide-image-off')).toBeNull();

    fireEvent.error(card.querySelector('img')!);

    expect(card.querySelector('img')).toBeNull();
    expect(card.querySelector('svg.lucide-image-off')).not.toBeNull();
  });
});

describe('문서 카드', () => {
  // M4-U8f 규약 8: 예전에는 "누를 수 없는 같은 크기의 칸"이었다. 이제 문서도 상세 창을 연다. 이름만 "상세 보기"다.
  it('문서 아이콘과 "PDF"가 보이는 미리보기 칸이 "<이름> 상세 보기" 버튼이고 "크게 보기" 버튼은 없다', async () => {
    await draw();
    const card = cardOf('resume.pdf');

    const open = within(card).getByRole('button', { name: 'resume.pdf 상세 보기' });
    expect(within(open).getByText('PDF')).toBeInTheDocument();
    expect(open.querySelector('svg.lucide-file-text')).not.toBeNull();
    expect(card.querySelector('img')).toBeNull();
    expect(within(card).queryByRole('button', { name: /크게 보기/ })).toBeNull();
  });

  it('문서 칸을 누르면 onOpen을 그 문서로 부른다', async () => {
    const { onOpen } = await draw();

    fireEvent.click(screen.getByRole('button', { name: 'resume.pdf 상세 보기' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(firstArg(onOpen)).toBe(RESUME);
  });

  it('이미지 카드의 미리보기 이름은 "크게 보기" 그대로이고 "상세 보기"가 아니다', async () => {
    await draw();

    expect(screen.getByRole('button', { name: 'photo.JPG 크게 보기' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'photo.JPG 상세 보기' })).toBeNull();
  });

  it('"크기 · 올린 날짜"만 보이고 가로·세로는 없다', async () => {
    await draw();
    const text = cardOf('resume.pdf').textContent ?? '';

    expect(text).toContain(`2.5 MB · ${formatDateTime(RESUME.createdAt)}`);
    expect(text).not.toContain('×');
  });
});

describe('사용처 표시', () => {
  it('사용 중이면 "사용 N곳", 아니면 "미사용"이다', async () => {
    await draw();

    expect(within(cardOf('used.png')).getByText('사용 3곳')).toBeInTheDocument();
    expect(within(cardOf('resume.pdf')).getByText('사용 1곳')).toBeInTheDocument();
    expect(within(cardOf('photo.JPG')).getByText('미사용')).toBeInTheDocument();
    expect(within(cardOf('photo.JPG')).queryByText(/사용 \d+곳/)).toBeNull();
  });
});

describe('다운로드 링크 (규약 13)', () => {
  it('저장된 주소를 download 속성의 일반 링크로 연다. 이름은 확장자만 저장된 파일의 것으로 바꾼다', async () => {
    await draw();

    const image = within(cardOf('photo.JPG')).getByRole('link', { name: 'photo.JPG 다운로드' });
    expect(image).toHaveAttribute('href', PHOTO.url);
    expect(image).toHaveAttribute('download', 'photo.webp');
    const used = within(cardOf('used.png')).getByRole('link', { name: 'used.png 다운로드' });
    expect(used).toHaveAttribute('download', 'used.webp');
    const document = within(cardOf('resume.pdf')).getByRole('link', {
      name: 'resume.pdf 다운로드',
    });
    expect(document).toHaveAttribute('href', RESUME.url);
    expect(document).toHaveAttribute('download', 'resume.pdf');
  });
});

describe('콜백·삭제 중', () => {
  it('크게 보기·주소 복사·삭제는 그 카드의 파일로 부른다', async () => {
    const { onOpen, onCopy, onDelete } = await draw();

    fireEvent.click(screen.getByRole('button', { name: 'used.png 크게 보기' }));
    fireEvent.click(screen.getByRole('button', { name: 'resume.pdf 주소 복사' }));
    fireEvent.click(screen.getByRole('button', { name: 'photo.JPG 삭제' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(firstArg(onOpen)).toBe(USED);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(firstArg(onCopy)).toBe(RESUME);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(firstArg(onDelete)).toBe(PHOTO);
  });

  it('isDeleting인 파일의 삭제 버튼은 비활성이고 눌러도 부르지 않는다. 다른 카드는 그대로다', async () => {
    const { onDelete } = await draw({ isDeleting: (item) => item.id === USED.id });

    const busy = screen.getByRole('button', { name: 'used.png 삭제' });
    fireEvent.click(busy);

    expect(
      (busy as HTMLButtonElement).disabled || busy.getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'photo.JPG 삭제' })).toBeEnabled();
  });
});
