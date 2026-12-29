import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateTime } from '@/lib/format-date-time';
import { bodyJsonOf, installHttpMock } from '../../../../test/admin/browser-mocks';
import {
  button,
  openEditor,
  POST_ID,
  resetEditorEnv,
  titleInput,
  typeTitle,
  user,
} from '../../../../test/admin/editor-env';
import {
  adminPost,
  callsOf,
  FakePostApi,
  openSeoFields,
  postPath,
  publishedPost,
  scheduledPost,
  sourceInput,
} from '../../../../test/admin/post-editor-harness';
import { createQueryWrapper } from '../../../../test/admin/render-admin';

/**
 * M4-U6 ① 선작성: 글 에디터 오른쪽 "발행 설정"의 카드 3개와 접는 SEO 칸 (지시서 동작 규약 12~15).
 * 색·크기·위치는 e2e/admin-post-editor-layout.spec.ts가, 즉시 반영 요청은 PostEditor.instant.spec.tsx가 본다.
 */

const http = installHttpMock();

vi.mock('next/navigation', async () =>
  (await import('../../../../test/admin/editor-env')).nextNavigationMock(),
);

vi.mock('@/components/markdown-editor/MarkdownSourceInput', async () => {
  const harness = await import('../../../../test/admin/post-editor-harness');
  return {
    MarkdownSourceInput: harness.MockMarkdownSourceInput,
    default: harness.MockMarkdownSourceInput,
  };
});

vi.mock('next/font/google', async () =>
  (await import('../../../../test/admin/post-editor-harness')).nextFontGoogleMock(),
);

vi.mock('@/lib/markdown-editor/render-preview', () => ({
  renderPreview: async () => ({ ok: true, node: null }),
  MAX_PREVIEW_CHARS: 200_000,
}));

const CARD_TITLES = ['분류', '커버와 요약', '주소와 검색 노출'] as const;
const REFLECT_ON_PUBLISH = '수정사항 발행 시 반영';
const SEO_TITLE = 'SEO 제목';
const SEO_DESCRIPTION = 'SEO 설명';

let api: FakePostApi;

function setup(post: ReturnType<typeof adminPost> | null) {
  api = new FakePostApi({ post });
  api.install(http);
}

const panel = () => screen.getByRole('complementary', { name: '발행 설정' });

/** 카드 제목(h2)에서 그 카드 전체를 찾는다(AdminCard의 테두리 클래스). */
function card(title: (typeof CARD_TITLES)[number]): HTMLElement {
  const found = within(panel())
    .getByRole('heading', { level: 2, name: title })
    .closest<HTMLElement>('.border-admin-line');
  if (!found) throw new Error(`"${title}" 카드를 찾지 못했다`);
  return found;
}

function expectInOrder(elements: HTMLElement[]) {
  for (const [index, element] of elements.slice(1).entries()) {
    expect(
      elements[index]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      `${index + 2}번째 요소가 앞 요소 다음에 온다`,
    ).toBeTruthy();
  }
}

const seoToggle = () => screen.getByRole('button', { name: 'SEO 제목과 설명' });
const seoInput = (name: string) => screen.queryByRole('textbox', { name });

beforeEach(() => {
  resetEditorEnv(http);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('카드 구성', () => {
  it.each([
    ['초안', () => adminPost()],
    ['발행 글', () => publishedPost()],
    ['예약 글', () => scheduledPost()],
  ])('%s: 카드 제목 h2가 분류 → 커버와 요약 → 주소와 검색 노출 순서다', async (_name, makePost) => {
    setup(makePost());
    await openEditor('서버 제목');

    const titles = within(panel())
      .getAllByRole('heading', { level: 2 })
      .map((item) => item.textContent);

    expect(titles).toEqual([...CARD_TITLES]);
    expect(new Set(CARD_TITLES.map(card)).size, '카드가 서로 다르다').toBe(CARD_TITLES.length);
  });

  it('새 글도 카드 3개이고 발행일·예약 시각은 없다', async () => {
    setup(null);
    const [{ PostEditor }, wrap] = await Promise.all([
      import('./PostEditor'),
      createQueryWrapper(),
    ]);
    render(wrap(<PostEditor postId="new" />));
    await sourceInput();

    for (const title of CARD_TITLES) expect(card(title)).toBeInTheDocument();
    expect(within(panel()).queryByText('발행일')).toBeNull();
    expect(within(panel()).queryByText('예약 시각')).toBeNull();
  });
});

describe('분류 카드 (규약 12)', () => {
  const fieldsOf = () => {
    const scope = within(card('분류'));
    return [
      scope.getByRole('combobox', { name: '카테고리' }),
      scope.getByRole('textbox', { name: '태그' }),
      scope.getByRole('switch', { name: 'Featured' }),
    ];
  };

  it('초안: 카테고리 → 태그 → Featured, 날짜·"즉시 반영" 없음', async () => {
    setup(adminPost());
    await openEditor('서버 제목');

    expectInOrder(fieldsOf());
    const scope = within(card('분류'));
    expect(scope.queryByText('발행일')).toBeNull();
    expect(scope.queryByText('즉시 반영')).toBeNull();
    expect(scope.queryByText('다른 글의 Featured는 해제됩니다.')).toBeNull();
  });

  it('발행 글: 맨 위에 발행일과 값, Featured에 "즉시 반영"과 설명이 이어진다', async () => {
    const post = publishedPost();
    setup(post);
    await openEditor('서버 제목');
    const scope = within(card('분류'));

    expect(scope.getByText(formatDateTime(post.publishedAt!))).toBeInTheDocument();
    expectInOrder([scope.getByText('발행일'), ...fieldsOf()]);
    expect(scope.queryByRole('button', { name: '예약 변경' })).toBeNull();
    expect(scope.getAllByText('즉시 반영')).toHaveLength(1);
    expect(scope.getByRole('switch', { name: 'Featured' })).toHaveAccessibleDescription(
      /다른 글의 Featured는 해제됩니다\./,
    );
  });

  it('예약 글: 맨 위에 예약 시각과 값, [예약 변경]과 "즉시 반영"', async () => {
    const post = scheduledPost();
    setup(post);
    await openEditor('서버 제목');
    const scope = within(card('분류'));

    expect(scope.getByText(formatDateTime(post.publishedAt!))).toBeInTheDocument();
    expectInOrder([
      scope.getByText('예약 시각'),
      scope.getByRole('button', { name: '예약 변경' }),
      ...fieldsOf(),
    ]);
    expect(scope.queryByText('발행일')).toBeNull();
    expect(scope.getAllByText('즉시 반영')).toHaveLength(2);
  });
});

describe('커버와 요약 카드 (규약 13)', () => {
  it('커버가 있으면 미리보기, [이미지 선택]·[지우기], URL 입력, 요약 순서다', async () => {
    setup(adminPost());
    await openEditor('서버 제목');
    const scope = within(card('커버와 요약'));
    const clear = scope.getByRole('button', { name: '커버 지우기' });

    expect(clear).toHaveTextContent(/^지우기$/);
    expectInOrder([
      scope.getByRole('img', { name: '커버 미리보기' }),
      scope.getByRole('button', { name: '이미지 선택' }),
      clear,
      scope.getByRole('textbox', { name: '커버 이미지 URL' }),
      scope.getByRole('textbox', { name: '요약' }),
    ]);
    expect(scope.getByText(/^\s*5\s*\/\s*300\s*$/)).toBeInTheDocument();
    expect(scope.queryByText(REFLECT_ON_PUBLISH)).toBeNull();
  });

  it('커버가 없으면 미리보기와 [지우기]가 없고 장식 아이콘 상자가 있다. URL 입력은 남는다', async () => {
    setup(adminPost({ coverImageUrl: null }));
    await openEditor('서버 제목');
    const scope = within(card('커버와 요약'));

    expect(scope.queryByRole('img')).toBeNull();
    expect(scope.queryByRole('button', { name: '커버 지우기' })).toBeNull();
    expect(scope.getByRole('button', { name: '이미지 선택' })).toBeEnabled();
    expect(scope.getByRole('textbox', { name: '커버 이미지 URL' })).toHaveValue('');
    const placeholder = card('커버와 요약').querySelector('.border-dashed');
    expect(placeholder).not.toBeNull();
    expect(placeholder!.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('[지우기]를 누르면 미리보기 대신 상자가 나오고 [지우기]가 사라진다', async () => {
    setup(adminPost());
    await openEditor('서버 제목');

    await user().click(button('커버 지우기'));

    expect(screen.queryByRole('img', { name: '커버 미리보기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '커버 지우기' })).toBeNull();
    expect(card('커버와 요약').querySelector('.border-dashed')).not.toBeNull();
  });

  it('발행 글의 요약에는 "수정사항 발행 시 반영"이 있다', async () => {
    setup(publishedPost());
    await openEditor('서버 제목');

    expect(within(card('커버와 요약')).getAllByText(REFLECT_ON_PUBLISH).length).toBeGreaterThan(0);
  });
});

describe('주소와 검색 노출 카드 (규약 14)', () => {
  it('초안: 주소 입력과 안내', async () => {
    setup(adminPost());
    await openEditor('서버 제목');
    const scope = within(card('주소와 검색 노출'));

    expect(scope.getByRole('textbox', { name: '주소(slug)' })).toHaveValue('editor-post');
    expect(scope.getByText('비워 두면 제목으로 만듭니다.')).toBeInTheDocument();
    expect(scope.queryByRole('button', { name: '주소 변경' })).toBeNull();
  });

  it.each([
    ['발행 글', () => publishedPost(), '/blog/published-post'],
    ['예약 글', () => scheduledPost(), '/blog/scheduled-post'],
  ])('%s: 주소 글자 + "즉시 반영" + [주소 변경]', async (_name, makePost, address) => {
    setup(makePost());
    await openEditor('서버 제목');
    const scope = within(card('주소와 검색 노출'));

    expect(scope.getByText(address)).toBeInTheDocument();
    expect(scope.getByText('즉시 반영')).toBeInTheDocument();
    expect(scope.getByRole('button', { name: '주소 변경' })).toBeEnabled();
    expect(scope.queryByRole('textbox', { name: '주소(slug)' })).toBeNull();
  });
});

describe('접는 SEO 칸 (규약 15)', () => {
  it('처음에는 닫혀 있고 두 입력이 없다. 버튼으로 여닫으며 aria-controls가 입력을 담은 칸을 가리킨다', async () => {
    setup(adminPost());
    await openEditor('서버 제목');
    expect(card('주소와 검색 노출')).toContainElement(seoToggle());
    expect(seoToggle()).toHaveAttribute('aria-expanded', 'false');
    expect(seoToggle()).toHaveAttribute('aria-controls');
    expect(seoInput(SEO_TITLE)).toBeNull();
    expect(seoInput(SEO_DESCRIPTION)).toBeNull();

    await user().click(seoToggle());

    expect(seoToggle()).toHaveAttribute('aria-expanded', 'true');
    const region = document.getElementById(seoToggle().getAttribute('aria-controls')!);
    expect(region).toContainElement(seoInput(SEO_TITLE));
    expect(region).toContainElement(seoInput(SEO_DESCRIPTION));

    await user().click(seoToggle());

    expect(seoToggle()).toHaveAttribute('aria-expanded', 'false');
    expect(seoInput(SEO_TITLE)).toBeNull();
    expect(seoInput(SEO_DESCRIPTION)).toBeNull();
  });

  it('저장된 SEO 값이 있어도 처음에는 닫혀 있고, 펴면 값이 보인다', async () => {
    setup(adminPost({ seoTitle: '저장된 SEO 제목', seoDescription: '저장된 SEO 설명' }));
    await openEditor('서버 제목');
    expect(seoToggle()).toHaveAttribute('aria-expanded', 'false');

    openSeoFields();

    expect(seoInput(SEO_TITLE)).toHaveValue('저장된 SEO 제목');
    expect(seoInput(SEO_DESCRIPTION)).toHaveValue('저장된 SEO 설명');
  });

  it('입력하고 닫은 뒤 저장해도 두 값이 요청에 들어가고, 다시 펴면 그대로 보인다', async () => {
    setup(adminPost({ version: 3 }));
    await openEditor('서버 제목');
    openSeoFields();
    fireEvent.change(seoInput(SEO_TITLE)!, { target: { value: '검색 제목' } });
    fireEvent.change(seoInput(SEO_DESCRIPTION)!, { target: { value: '검색 설명' } });
    await user().click(seoToggle());
    expect(seoInput(SEO_TITLE)).toBeNull();

    await user().click(button('임시저장'));

    await waitFor(() => expect(callsOf(http, 'PATCH', postPath(POST_ID))).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PATCH', postPath(POST_ID))[0]!)).toEqual({
      seoTitle: '검색 제목',
      seoDescription: '검색 설명',
      expectedVersion: 3,
    });
    openSeoFields();
    expect(seoInput(SEO_TITLE)).toHaveValue('검색 제목');
  });

  it('한 번도 펴지 않은 발행 글의 첫 작업본 저장에도 저장된 SEO 값이 그대로 들어간다', async () => {
    setup(publishedPost({ seoTitle: '저장된 SEO 제목', seoDescription: '저장된 SEO 설명' }));
    await openEditor('서버 제목');
    expect(seoToggle()).toHaveAttribute('aria-expanded', 'false');
    await typeTitle('제목만 고침');
    expect(titleInput()).toHaveValue('제목만 고침');

    await user().click(button('임시저장'));

    const draftPath = postPath(POST_ID, '/draft');
    await waitFor(() => expect(callsOf(http, 'PUT', draftPath)).toHaveLength(1));
    expect(bodyJsonOf(callsOf(http, 'PUT', draftPath)[0]!)).toMatchObject({
      title: '제목만 고침',
      seoTitle: '저장된 SEO 제목',
      seoDescription: '저장된 SEO 설명',
    });
  });
});
