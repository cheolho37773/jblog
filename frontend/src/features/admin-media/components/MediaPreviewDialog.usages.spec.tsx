import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaListItem } from '@/lib/media/media-api';
import {
  errorResponse,
  installHttpMock,
  jsonResponse,
  polyfillDialog,
} from '../../../../test/admin/browser-mocks';
import {
  deferred,
  documentNamed,
  imageNamed,
  usageItem,
  type UsageItem,
} from '../../../../test/admin/media-library-harness';

/**
 * M4-U8f ① 선작성: 상세 창 MediaPreviewDialog의 사용처 영역·문서 (지시서 규약 7~11 중 jsdom에서 볼 수 있는 것).
 * 폭별 배치·스크롤·이미지 비율·Tab 순환·이동은 E2E가 본다. 여기서는 구조(region "사용처" + h3), 문서 모드, 사용처 실패 시 나머지 동작,
 * 화살표 키(사용처 영역 안이면 파일을 옮기지 않는다), DOM 순서, 다시 시도 뒤 포커스를 본다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/media',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

type Props = { items: MediaListItem[]; initialId: string; onClose: () => void };

async function loadDialog(): Promise<ComponentType<Props>> {
  const path = './MediaPreviewDialog';
  return ((await import(/* @vite-ignore */ path)) as { MediaPreviewDialog: ComponentType<Props> })
    .MediaPreviewDialog;
}

const ONE = imageNamed('one.png', { url: '/uploads/2026/12/1-one.webp' });
const TWO = imageNamed('two.png', { url: '/uploads/2026/12/2-two.webp' });
const IMAGES = [ONE, TWO];
const DOC_A = documentNamed('resume.pdf', {
  url: '/uploads/2026/12/5-resume.pdf',
  sizeBytes: 2.5 * 1024 * 1024,
});
const DOC_B = documentNamed('paper.pdf', { url: '/uploads/2026/12/6-paper.pdf', sizeBytes: 1024 });
const DOCS = [DOC_A, DOC_B];

let usagesById: Map<string, UsageItem[]>;
let onUsages: ((id: string) => Response | Promise<Response>) | undefined;

async function open(items: MediaListItem[] = IMAGES, initialId = items[0]!.id) {
  const MediaPreviewDialog = await loadDialog();
  const onClose = vi.fn();
  await act(async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MediaPreviewDialog items={items} initialId={initialId} onClose={onClose} />
      </QueryClientProvider>,
    );
  });
  return { onClose };
}

const dialogNamed = (name: string) => screen.getByRole('dialog', { name });
const region = () => screen.getByRole('region', { name: '사용처' });
const usageCalls = (id: string) => http.callsTo(`/api/admin/media/${id}/usages`, 'GET');

beforeEach(() => {
  http.reset();
  polyfillDialog();
  usagesById = new Map();
  onUsages = undefined;
  http.respondWith((call) => {
    const id = /^\/api\/admin\/media\/([^/]+)\/usages$/.exec(call.path.split('?')[0]!)?.[1];
    if (!id) return errorResponse(500, 'UNPLANNED');
    return onUsages?.(id) ?? jsonResponse(200, { items: usagesById.get(id) ?? [] });
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

describe('사용처 영역 구조 (규약 7·11)', () => {
  it('창 안에 h3 "사용처"가 붙은 region "사용처"가 있고 그 안에 지금 파일의 사용처 목록이 있다', async () => {
    usagesById.set(ONE.id, [usageItem('project', { ownerId: '5', title: 'jblog' })]);
    await open();

    const area = region();
    expect(within(dialogNamed('one.png')).getByRole('region', { name: '사용처' })).toBe(area);
    expect(within(area).getByRole('heading', { level: 3, name: '사용처' })).toBeInTheDocument();
    expect(await within(area).findByRole('link', { name: 'jblog' })).toHaveAttribute(
      'href',
      '/admin/projects/5',
    );
    expect(usageCalls(ONE.id)).toHaveLength(1);
  });

  it('다음 파일로 옮기면 그 파일의 사용처를 조회하고, 앞 파일의 사용처가 새 이름 옆에 남지 않는다', async () => {
    usagesById.set(ONE.id, [usageItem('project', { ownerId: '5', title: '첫 파일의 프로젝트' })]);
    usagesById.set(TWO.id, [usageItem('experience', { ownerId: '8', title: '둘째 파일의 회사' })]);
    await open();
    await within(region()).findByText('첫 파일의 프로젝트');

    fireEvent.click(within(dialogNamed('one.png')).getByRole('button', { name: '다음 이미지' }));

    expect(within(region()).queryByText('첫 파일의 프로젝트')).toBeNull();
    expect(await within(region()).findByText('둘째 파일의 회사')).toBeInTheDocument();
    expect(usageCalls(TWO.id)).toHaveLength(1);
  });

  it('앞 파일의 응답이 늦게 와도 지금 파일의 목록을 덮지 않는다', async () => {
    const slow = deferred();
    usagesById.set(ONE.id, [usageItem('project', { ownerId: '5', title: '늦게 온 목록' })]);
    usagesById.set(TWO.id, [usageItem('experience', { ownerId: '8', title: '지금 파일의 목록' })]);
    onUsages = async (id) => {
      if (id === ONE.id) await slow.gate;
      return jsonResponse(200, { items: usagesById.get(id) });
    };
    await open();

    fireEvent.click(within(dialogNamed('one.png')).getByRole('button', { name: '다음 이미지' }));
    await within(region()).findByText('지금 파일의 목록');
    await act(async () => {
      slow.release();
      await Promise.resolve();
    });

    expect(within(region()).getByText('지금 파일의 목록')).toBeInTheDocument();
    expect(within(region()).queryByText('늦게 온 목록')).toBeNull();
  });
});

describe('문서 상세 창 (규약 8)', () => {
  it('문서도 받는다: 미리보기 자리에 FileText와 "PDF", 이미지는 없고, 크기 줄은 크기만 쓴다', async () => {
    await open(DOCS);

    const dialog = dialogNamed('resume.pdf');
    expect(within(dialog).getByText('PDF')).toBeInTheDocument();
    expect(dialog.querySelector('svg.lucide-file-text')).not.toBeNull();
    expect(dialog.querySelector('img')).toBeNull();
    expect(dialog.textContent).toContain('2.5 MB');
    expect(dialog.textContent).not.toContain('×');
    expect(within(dialog).getByText('1 / 2')).toBeInTheDocument();
  });

  it('이전·다음 이름은 "이전 문서"·"다음 문서"이고 이미지 이름은 없다', async () => {
    await open(DOCS);
    const dialog = dialogNamed('resume.pdf');

    expect(within(dialog).getByRole('button', { name: '이전 문서' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(dialog).getByRole('button', { name: '다음 문서' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '이전 이미지' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: '다음 이미지' })).toBeNull();
  });

  it('"다음 문서"는 보고 있는 문서 안에서 옮기고 그 문서의 사용처를 조회한다', async () => {
    usagesById.set(DOC_B.id, [usageItem('profile', { ownerId: '1' })]);
    await open(DOCS);

    fireEvent.click(within(dialogNamed('resume.pdf')).getByRole('button', { name: '다음 문서' }));

    const dialog = dialogNamed('paper.pdf');
    expect(within(dialog).getByText('2 / 2')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '다음 문서' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(await within(region()).findByRole('link', { name: '프로필' })).toHaveAttribute(
      'href',
      '/admin/profile',
    );
  });

  it('이미지 창의 이전·다음 이름은 그대로다("이전 이미지"·"다음 이미지")', async () => {
    await open(IMAGES);

    const dialog = dialogNamed('one.png');
    expect(within(dialog).getByRole('button', { name: '이전 이미지' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '다음 이미지' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '다음 문서' })).toBeNull();
  });

  it('다운로드는 저장된 주소와 문서 이름, 주소 복사는 문서 주소를 쓴다', async () => {
    await open(DOCS);
    const dialog = dialogNamed('resume.pdf');

    const link = within(dialog).getByRole('link', { name: '다운로드' });
    expect(link).toHaveAttribute('href', DOC_A.url);
    expect(link).toHaveAttribute('download', 'resume.pdf');
    fireEvent.click(within(dialog).getByRole('button', { name: '주소 복사' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(DOC_A.url));
    await waitFor(() =>
      expect(within(dialog).getByText('주소를 복사했습니다.')).toBeInTheDocument(),
    );
  });

  it('문서가 하나면 이전·다음 버튼을 그리지 않는다', async () => {
    await open([DOC_A]);

    const dialog = dialogNamed('resume.pdf');
    expect(within(dialog).queryByRole('button', { name: /이전 문서|다음 문서/ })).toBeNull();
  });
});

describe('사용처를 불러오지 못해도 (규약 9)', () => {
  beforeEach(() => {
    onUsages = () => errorResponse(500, 'INTERNAL_ERROR');
  });

  it('영역 안에 오류와 "다시 시도"를 보이되 창의 다른 동작은 그대로 쓴다', async () => {
    const { onClose } = await open();
    const dialog = dialogNamed('one.png');

    expect(await within(region()).findByRole('alert')).toHaveTextContent(
      '사용처를 불러오지 못했습니다.',
    );
    expect(within(region()).getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    expect(dialog.querySelector('img')).toHaveAttribute('src', ONE.url);
    expect(within(dialog).getByRole('link', { name: '다운로드' })).toHaveAttribute('href', ONE.url);
    fireEvent.click(within(dialog).getByRole('button', { name: '주소 복사' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(ONE.url));
    fireEvent.click(within(dialog).getByRole('button', { name: '다음 이미지' }));
    expect(within(dialogNamed('two.png')).getByText('2 / 2')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(dialogNamed('two.png')).getByRole('button', { name: '닫기' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('화살표 키 (규약 10)', () => {
  const linkUsages = () =>
    usagesById.set(ONE.id, [
      usageItem('project', { ownerId: '5', title: '프로젝트 하나' }),
      usageItem('project', { ownerId: '6', title: '프로젝트 둘' }),
    ]);

  it('포커스가 사용처 영역 안(링크)에 있으면 왼쪽·오른쪽 화살표로 파일을 옮기지 않는다', async () => {
    linkUsages();
    await open();
    const link = await within(region()).findByRole('link', { name: '프로젝트 하나' });
    link.focus();
    expect(link).toHaveFocus();

    fireEvent.keyDown(link, { key: 'ArrowRight' });
    fireEvent.keyDown(link, { key: 'ArrowLeft' });

    expect(dialogNamed('one.png')).toBeInTheDocument();
    expect(link).toBeInTheDocument();
    expect(link).toHaveFocus();
  });

  it('사용처 영역의 "다시 시도" 버튼에 포커스가 있을 때도 파일을 옮기지 않는다', async () => {
    onUsages = () => errorResponse(500, 'INTERNAL_ERROR');
    await open();
    const retry = await within(region()).findByRole('button', { name: '다시 시도' });
    retry.focus();

    fireEvent.keyDown(retry, { key: 'ArrowRight' });

    expect(dialogNamed('one.png')).toBeInTheDocument();
  });

  it('사용처 영역 밖(주소 복사 버튼·다음 버튼)에 포커스가 있으면 지금처럼 파일을 옮긴다', async () => {
    linkUsages();
    await open();
    const dialog = dialogNamed('one.png');
    const copy = within(dialog).getByRole('button', { name: '주소 복사' });
    copy.focus();

    fireEvent.keyDown(copy, { key: 'ArrowRight' });

    expect(dialogNamed('two.png')).toBeInTheDocument();
    const next = within(dialogNamed('two.png')).getByRole('button', { name: '이전 이미지' });
    next.focus();
    fireEvent.keyDown(next, { key: 'ArrowLeft' });
    expect(dialogNamed('one.png')).toBeInTheDocument();
  });
});

describe('DOM·Tab 순서 (규약 11)', () => {
  it('다운로드 → 주소 복사 → 닫기 → 이전 → 다음 → 사용처 순서다', async () => {
    usagesById.set(ONE.id, [usageItem('project', { ownerId: '5', title: 'jblog' })]);
    await open();
    const dialog = dialogNamed('one.png');
    await within(region()).findByRole('link', { name: 'jblog' });

    const ordered = [
      within(dialog).getByRole('link', { name: '다운로드' }),
      within(dialog).getByRole('button', { name: '주소 복사' }),
      within(dialog).getByRole('button', { name: '닫기' }),
      within(dialog).getByRole('button', { name: '이전 이미지' }),
      within(dialog).getByRole('button', { name: '다음 이미지' }),
      region(),
    ];

    for (let index = 0; index < ordered.length - 1; index += 1) {
      expect(
        ordered[index]!.compareDocumentPosition(ordered[index + 1]!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        `${index}번째 다음에 ${index + 1}번째`,
      ).toBeTruthy();
    }
  });

  it('문서 창도 같은 순서다(다운로드 → 주소 복사 → 닫기 → 이전 문서 → 다음 문서 → 사용처)', async () => {
    await open(DOCS);
    const dialog = dialogNamed('resume.pdf');

    const ordered = [
      within(dialog).getByRole('link', { name: '다운로드' }),
      within(dialog).getByRole('button', { name: '주소 복사' }),
      within(dialog).getByRole('button', { name: '닫기' }),
      within(dialog).getByRole('button', { name: '이전 문서' }),
      within(dialog).getByRole('button', { name: '다음 문서' }),
      region(),
    ];

    for (let index = 0; index < ordered.length - 1; index += 1) {
      expect(
        ordered[index]!.compareDocumentPosition(ordered[index + 1]!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });
});

describe('다시 시도 뒤 포커스 (규약 6)', () => {
  it('버튼에 포커스가 있다가 성공해서 버튼이 사라지면 포커스를 사용처 영역으로 옮긴다(body로 잃지 않는다)', async () => {
    let attempt = 0;
    onUsages = () => {
      attempt += 1;
      return attempt === 1
        ? errorResponse(500, 'INTERNAL_ERROR')
        : jsonResponse(200, { items: [usageItem('project', { ownerId: '5', title: 'jblog' })] });
    };
    await open();
    const retry = await within(region()).findByRole('button', { name: '다시 시도' });
    retry.focus();
    expect(retry).toHaveFocus();

    fireEvent.click(retry);

    await within(region()).findByRole('link', { name: 'jblog' });
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(region().contains(document.activeElement)).toBe(true);
  });

  it('포커스가 버튼에 없었다면(닫기에 있었다면) 성공해도 포커스를 가져오지 않는다', async () => {
    let attempt = 0;
    onUsages = () => {
      attempt += 1;
      return attempt === 1
        ? errorResponse(500, 'INTERNAL_ERROR')
        : jsonResponse(200, { items: [usageItem('project', { ownerId: '5', title: 'jblog' })] });
    };
    await open();
    const retry = await within(region()).findByRole('button', { name: '다시 시도' });
    const close = within(dialogNamed('one.png')).getByRole('button', { name: '닫기' });
    close.focus();

    fireEvent.click(retry);

    await within(region()).findByRole('link', { name: 'jblog' });
    expect(close).toHaveFocus();
  });
});
