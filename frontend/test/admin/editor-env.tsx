// M3-12b2 에디터 컴포넌트 테스트 공용 준비물. vi.mock은 호이스팅이 파일 단위라 각 spec에 두고,
// 여기서는 모의에 쓸 구현과 에디터를 열고 다루는 도구만 내보낸다.
//   vi.mock('next/navigation', async () => (await import('<경로>/editor-env')).nextNavigationMock());
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, vi } from 'vitest';
import { polyfillDialog, type HttpMock } from './browser-mocks';
import {
  installDesktopMatchMedia,
  sourceInput,
  useEditorFakeTimers as installEditorFakeTimers,
} from './post-editor-harness';
import { createQueryWrapper } from './render-admin';

export const POST_ID = 12;
export const AUTOSAVE_MS = 30_000;

export const routerMock = {
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
};

export function nextNavigationMock(): Record<string, unknown> {
  return {
    useRouter: () => routerMock,
    usePathname: () => `/admin/posts/${POST_ID}`,
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
    redirect: vi.fn(),
  };
}

/** 테스트마다 부른다: 요청 기록·백업·창·시계를 처음 상태로 돌린다. */
export function resetEditorEnv(http: HttpMock): void {
  http.reset();
  window.localStorage.clear();
  polyfillDialog();
  installDesktopMatchMedia();
  installEditorFakeTimers();
}

/** 글 편집 화면을 열고 불러오기가 끝날 때까지(제목이 expectedTitle이 될 때까지) 기다린다. */
export async function openEditor(expectedTitle: string) {
  const [{ PostEditor }, wrap] = await Promise.all([
    import('../../src/features/admin-posts/components/PostEditor'),
    createQueryWrapper(),
  ]);
  const view = render(wrap(<PostEditor postId={POST_ID} />));
  await waitFor(() => expect(titleInput()).toHaveValue(expectedTitle));
  await sourceInput();
  return view;
}

export const titleInput = () => screen.getByRole('textbox', { name: '제목' });
export const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
export const button = (name: string) => screen.getByRole('button', { name });
export const nonGetCalls = (http: HttpMock) => http.calls.filter((call) => call.method !== 'GET');

export async function typeTitle(text: string) {
  const actor = user();
  await actor.clear(titleInput());
  await actor.type(titleInput(), text);
}

/** 브라우저가 Esc에 하는 일: cancel 이벤트 뒤 dialog를 닫는다. */
export function pressEscape(dialog: HTMLElement) {
  act(() => {
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    (dialog as HTMLDialogElement).close();
  });
}
