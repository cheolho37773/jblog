import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  FakeMediaApi,
  imageFile,
  installNodeFormData,
} from '../../../../test/admin/post-editor-harness';
import {
  button,
  click,
  deferredResponse,
  documentResponse,
  FakeProfileServer,
  field,
  fileInput,
  installProfileApis,
  LINKS,
  makeProfile,
  newClient,
  openManager,
  polite,
  PROFILE_PATH,
  renderManager,
  saveButton,
  sleep,
  type,
  waitForCalls,
} from '../../../../test/admin/profile-harness';

/**
 * M4-08b ① 선작성: 관리자 프로필 화면 ProfileManager — 다시 불러오기·이탈 경고·화면을 떠난 뒤 (지시서 동작 규약 4·17·18).
 * - 폼 값은 처음 불러왔을 때 한 번만 채운다. 창 포커스 등으로 다시 불러와도, 그 재조회가 실패해도 입력 중인 값과 폼은 그대로다.
 * - 저장하지 않은 변경·저장 중·PDF 올리는 중이면 beforeunload로 막는다. 저장된 뒤에는 막지 않는다.
 * - 늦게 온 응답이 화면을 떠난 뒤 상태를 바꾸지 않는다(떠난 뒤 같은 캐시로 다시 열어도 안내·값이 새지 않는다).
 * 다시 불러오기는 창 포커스와 같은 효과를 내는 client.invalidateQueries로 일으킨다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/profile',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let server: FakeProfileServer;
let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;
let restoreFormData: () => void;

beforeEach(async () => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/profile');
  restoreFormData = await installNodeFormData();
  server = new FakeProfileServer(makeProfile({ socialLinks: [LINKS[0]] }));
  media = new FakeMediaApi();
  installProfileApis(http, server, media);
  client = newClient();
});

afterEach(() => {
  restoreFormData();
  location.restore();
  client.clear();
});

const putCalls = () => http.callsTo(PROFILE_PATH, 'PUT');
const getCalls = () => http.callsTo(PROFILE_PATH, 'GET');
const refetch = async (expectedGets: number) => {
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['admin', 'profile'] });
  });
  await waitFor(() => expect(getCalls()).toHaveLength(expectedGets));
  await sleep(20);
};
const chooseFile = () =>
  fireEvent.change(fileInput(), {
    target: { files: [imageFile('resume.pdf', 'application/pdf')] },
  });
const blocked = (): boolean => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('다시 불러와도 입력을 덮어쓰지 않는다 (규약 4)', () => {
  it('다시 불러온 값이 달라도 입력 중인 필드와 입력하지 않은 필드 모두 처음 값 그대로다', async () => {
    await openManager(client);
    type(field('이름'), '입력 중인 이름');
    server.profile = makeProfile({
      name: '서버가 바뀐 이름',
      title: '서버가 바뀐 직함',
      socialLinks: [LINKS[1], LINKS[2]],
    });

    await refetch(2);

    expect(field('이름')).toHaveValue('입력 중인 이름');
    expect(field('직함')).toHaveValue('Backend Developer');
    expect(screen.getByRole('textbox', { name: '1번째 링크 URL' })).toHaveValue(LINKS[0].url);
    expect(screen.queryByRole('textbox', { name: '2번째 링크 URL' })).toBeNull();
  });

  it('다시 불러오는 도중에도 폼은 그대로 있다(불러오는 중 안내로 바뀌지 않는다)', async () => {
    await openManager(client);
    type(field('이름'), '입력 중인 이름');
    const slow = deferredResponse();
    server.onGet = () => slow.promise;

    await act(async () => {
      void client.invalidateQueries({ queryKey: ['admin', 'profile'] });
    });
    await waitFor(() => expect(getCalls()).toHaveLength(2));

    expect(field('이름')).toHaveValue('입력 중인 이름');
    expect(screen.queryByRole('status')).toBeNull();
    await slow.resolve(jsonResponse(200, makeProfile()));
  });

  it('다시 불러오기가 실패해도 폼과 입력 값은 그대로다', async () => {
    await openManager(client);
    type(field('이름'), '입력 중인 이름');
    server.onGet = () => errorResponse(500, 'INTERNAL_ERROR');

    await refetch(2);

    expect(field('이름')).toHaveValue('입력 중인 이름');
    expect(screen.getByRole('button', { name: '저장' })).toBeInTheDocument();
  });

  it('처음 404(빈 폼)였다가 다시 불러온 값이 생겨도 입력 중인 값은 그대로다', async () => {
    server.profile = null;
    await openManager(client);
    type(field('이름'), '처음 쓰는 이름');
    server.profile = makeProfile({ name: '다른 창에서 저장한 이름' });

    await refetch(2);

    expect(field('이름')).toHaveValue('처음 쓰는 이름');
    expect(field('직함')).toHaveValue('');
  });

  it('저장하지 않고 다시 불러온 뒤 저장해도 화면의 입력이 나간다(나중 저장이 이긴다)', async () => {
    await openManager(client);
    type(field('이름'), '내 입력');
    server.profile = makeProfile({ name: '다른 창 값' });
    await refetch(2);

    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(JSON.parse(putCalls()[0]!.body!)).toMatchObject({ name: '내 입력' });
  });
});

describe('이탈 경고 beforeunload (규약 17)', () => {
  it('바뀐 것이 없으면 막지 않는다', async () => {
    await openManager(client);

    expect(blocked()).toBe(false);
  });

  it('저장하지 않은 변경이 있으면 막는다', async () => {
    await openManager(client);

    type(field('Bio'), '바뀐 Bio');

    expect(blocked()).toBe(true);
  });

  it('소셜 링크만 바꿔도 막는다', async () => {
    await openManager(client);

    click(button('링크 추가'));

    expect(blocked()).toBe(true);
  });

  it('바꿨다가 원래대로 돌려놓으면 막지 않는다', async () => {
    await openManager(client);

    type(field('Bio'), '바뀐 Bio');
    type(field('Bio'), 'Bio입니다.');

    expect(blocked()).toBe(false);
  });

  it('저장 중에는 막고, 저장이 끝나면 막지 않는다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    await openManager(client);
    type(field('Bio'), '바뀐 Bio');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    expect(blocked()).toBe(true);

    await slow.resolve(
      jsonResponse(200, makeProfile({ bio: '바뀐 Bio', socialLinks: [LINKS[0]] })),
    );
    await waitFor(() => expect(polite()).toContain('프로필을 저장했습니다.'));
    expect(blocked()).toBe(false);
  });

  it('저장하는 동안 더 고친 필드가 있으면 저장이 끝나도 막는다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    await openManager(client);
    type(field('Bio'), '바뀐 Bio');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    type(field('직함'), '저장 중에 고친 직함');

    await slow.resolve(
      jsonResponse(200, makeProfile({ bio: '바뀐 Bio', socialLinks: [LINKS[0]] })),
    );

    await waitFor(() => expect(polite()).toContain('프로필을 저장했습니다.'));
    expect(blocked()).toBe(true);
  });

  it('저장에 실패하면 계속 막는다', async () => {
    server.onPut = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    type(field('Bio'), '바뀐 Bio');
    click(saveButton());
    await screen.findByRole('alert');

    expect(blocked()).toBe(true);
  });

  it('화면을 닫으면(unmount) 경고 리스너도 사라진다', async () => {
    const { unmount } = await openManager(client);
    type(field('Bio'), '바뀐 Bio');
    expect(blocked()).toBe(true);

    unmount();

    expect(blocked()).toBe(false);
  });
});

describe('화면을 떠난 뒤 늦은 응답 (규약 18)', () => {
  it('저장 응답이 화면을 떠난 뒤 오면 다시 연 화면에 성공 안내가 새지 않는다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    const first = await openManager(client);
    type(field('이름'), '떠나기 전 이름');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    first.unmount();
    await slow.resolve(
      jsonResponse(200, makeProfile({ name: '떠나기 전 이름', socialLinks: [LINKS[0]] })),
    );
    await sleep(20);
    server.onPut = undefined;
    const second = await openManager(client);

    expect(polite()).not.toContain('프로필을 저장했습니다.');
    expect(screen.queryByRole('alert')).toBeNull();
    second.unmount();
  });

  it('저장 실패 응답이 화면을 떠난 뒤 와도 다시 연 화면에 오류 안내가 새지 않는다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    const first = await openManager(client);
    type(field('이름'), '떠나기 전 이름');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);

    first.unmount();
    await slow.resolve(errorResponse(500, 'INTERNAL_ERROR'));
    await sleep(20);
    const second = await openManager(client);

    expect(screen.queryByRole('alert')).toBeNull();
    second.unmount();
  });

  it('PDF 올리기 응답이 화면을 떠난 뒤 오면 다시 연 화면의 값·안내를 바꾸지 않는다', async () => {
    const slow = deferredResponse();
    media.once('POST', () => slow.promise);
    const first = await openManager(client);
    chooseFile();
    await waitFor(() => expect(http.callsTo('/api/admin/media', 'POST')).toHaveLength(1));

    first.unmount();
    await slow.resolve(documentResponse());
    await sleep(20);
    const second = await openManager(client);

    expect(field('이력서 URL')).toHaveValue('');
    expect(polite()).not.toContain('PDF를 올렸습니다');
    expect(screen.queryByRole('alert')).toBeNull();
    second.unmount();
  });

  it('화면을 떠난 뒤에는 경고 리스너가 남지 않아 PDF를 올리던 중이었어도 막지 않는다', async () => {
    const slow = deferredResponse();
    media.once('POST', () => slow.promise);
    const first = await openManager(client);
    chooseFile();
    await waitFor(() => expect(http.callsTo('/api/admin/media', 'POST')).toHaveLength(1));
    expect(blocked()).toBe(true);

    first.unmount();

    expect(blocked()).toBe(false);
    await slow.resolve(documentResponse());
  });
});

describe('다시 열 때 캐시의 옛 값으로 채우지 않는다 (규약 4)', () => {
  const NEW_VALUES = makeProfile({ name: '다른 창에서 저장한 이름', title: '다른 창 직함' });

  it('같은 캐시로 다시 열면 새 응답이 올 때까지 로딩이고 폼이 없으며, 온 뒤에는 새 값으로 채운다', async () => {
    const first = await openManager(client);
    expect(field('이름')).toHaveValue('Example Kim');
    first.unmount();
    server.profile = NEW_VALUES;
    const slow = deferredResponse();
    server.onGet = () => slow.promise;

    const second = await renderManager(client);

    expect(await screen.findByRole('status')).toHaveTextContent('프로필을 불러오고 있습니다…');
    expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^저장/ })).toBeNull();
    await slow.resolve(jsonResponse(200, NEW_VALUES));
    expect(await screen.findByRole('textbox', { name: '이름' })).toHaveValue(
      '다른 창에서 저장한 이름',
    );
    expect(field('직함')).toHaveValue('다른 창 직함');
    second.unmount();
  });

  it('캐시가 null(아직 없음)이었고 그사이 프로필이 생겼으면 새 값으로 채운다(빈 폼 저장으로 덮어쓰기 방지)', async () => {
    server.profile = null;
    const first = await openManager(client);
    expect(field('이름')).toHaveValue('');
    first.unmount();
    server.profile = NEW_VALUES;
    const slow = deferredResponse();
    server.onGet = () => slow.promise;

    const second = await renderManager(client);

    expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
    await slow.resolve(jsonResponse(200, NEW_VALUES));
    expect(await screen.findByRole('textbox', { name: '이름' })).toHaveValue(
      '다른 창에서 저장한 이름',
    );
    second.unmount();
  });

  it('다시 연 첫 조회가 실패하면 캐시가 있어도 실패 문구만 보이고 폼이 없다', async () => {
    const first = await openManager(client);
    first.unmount();
    server.onGet = () => errorResponse(500, 'INTERNAL_ERROR');

    const second = await renderManager(client);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '프로필을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^저장/ })).toBeNull();
    second.unmount();
  });
});

const submitForm = () => fireEvent.submit(field('이름').closest('form')!);

describe('서로 잠금: Enter(폼 제출)로도 겹치지 않는다 (규약 12·15, 독립 검증 보충)', () => {
  it('PDF를 올리는 중에 Enter로 제출해도 저장 요청이 나가지 않는다', async () => {
    const slow = deferredResponse();
    media.once('POST', () => slow.promise);
    await openManager(client);
    type(field('이름'), '올리는 중에 고친 이름');
    chooseFile();
    await waitFor(() => expect(http.callsTo('/api/admin/media', 'POST')).toHaveLength(1));

    submitForm();
    await sleep(20);

    expect(putCalls()).toEqual([]);
    await slow.resolve(documentResponse());
    await waitFor(() => expect(polite()).toContain('PDF를 올렸습니다'));
  });

  it('저장 중에 Enter로 다시 제출해도 요청은 1개다', async () => {
    const slow = deferredResponse();
    server.onPut = () => slow.promise;
    await openManager(client);
    type(field('이름'), '저장할 이름');

    submitForm();
    await waitForCalls(http, 'PUT', 1);
    submitForm();
    submitForm();
    await sleep(20);

    expect(putCalls()).toHaveLength(1);
    await slow.resolve(
      jsonResponse(200, makeProfile({ name: '저장할 이름', socialLinks: [LINKS[0]] })),
    );
  });
});

describe('StrictMode·떠난 뒤 도착한 저장 응답 (규약 4·18, 독립 검증 보충)', () => {
  it('StrictMode(효과·상태 두 번 실행)에서도 폼은 한 번 채워지고 입력·재조회가 값을 지키지 않는 일이 없다', async () => {
    const { StrictMode } = await import('react');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const loaded = (await import('./ProfileManager')) as {
      ProfileManager: () => React.JSX.Element;
    };
    const { render } = await import('@testing-library/react');
    await act(async () => {
      render(
        <StrictMode>
          <QueryClientProvider client={client}>
            <loaded.ProfileManager />
          </QueryClientProvider>
        </StrictMode>,
      );
    });
    await screen.findByRole('textbox', { name: '이름' });
    expect(field('이름')).toHaveValue('Example Kim');
    type(field('이름'), 'StrictMode 입력');
    server.profile = makeProfile({ name: '서버가 바뀐 이름' });

    await act(async () => {
      await client.invalidateQueries({ queryKey: ['admin', 'profile'] });
    });
    await sleep(20);

    expect(field('이름')).toHaveValue('StrictMode 입력');
    expect(screen.getAllByRole('button', { name: '저장' })).toHaveLength(1);
  });

  it('저장 중 화면을 떠나 다시 열고(로딩 중) 저장 응답이 도착해도 폼은 정상으로 열리고 성공 안내가 새지 않는다', async () => {
    const slowPut = deferredResponse();
    server.onPut = () => slowPut.promise;
    const first = await openManager(client);
    type(field('이름'), '떠나며 저장한 이름');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    first.unmount();
    const slowGet = deferredResponse();
    server.onGet = () => slowGet.promise;
    const second = await renderManager(client);
    expect(await screen.findByRole('status')).toBeInTheDocument();

    await slowPut.resolve(
      jsonResponse(200, makeProfile({ name: '떠나며 저장한 이름', socialLinks: [LINKS[0]] })),
    );
    await slowGet.resolve(
      jsonResponse(200, makeProfile({ name: '떠나며 저장한 이름', socialLinks: [LINKS[0]] })),
    );

    expect(await screen.findByRole('textbox', { name: '이름' })).toHaveValue('떠나며 저장한 이름');
    expect(polite()).not.toContain('프로필을 저장했습니다.');
    expect(screen.queryByRole('alert')).toBeNull();
    second.unmount();
  });
});

describe('이전 화면에서 보낸 저장의 늦은 응답 (규약 2·4·16, Codex r1)', () => {
  const PUT_VALUES = makeProfile({ name: '옛 저장 응답의 이름', socialLinks: [LINKS[0]] });
  const GET_VALUES = makeProfile({ name: '새 조회의 이름', socialLinks: [LINKS[0]] });

  /** 저장 요청을 보낸 채 화면을 떠났다가 다시 열고(첫 조회는 붙잡아 둔다) 두 응답 손잡이를 돌려준다. */
  async function leaveDuringSaveAndReopen() {
    const slowPut = deferredResponse();
    server.onPut = () => slowPut.promise;
    const first = await openManager(client);
    type(field('이름'), '옛 저장 응답의 이름');
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
    first.unmount();
    const slowGet = deferredResponse();
    server.onGet = () => slowGet.promise;
    const second = await renderManager(client);
    await screen.findByRole('status');
    return { slowPut, slowGet, second };
  }

  it('① 새 조회보다 먼저 온 옛 저장 응답은 첫 조회로 인정되지 않는다: 조회가 올 때까지 로딩이고 조회 값으로 열린다', async () => {
    const { slowPut, slowGet, second } = await leaveDuringSaveAndReopen();

    await slowPut.resolve(jsonResponse(200, PUT_VALUES));
    await sleep(20);

    expect(screen.getByRole('status')).toHaveTextContent('프로필을 불러오고 있습니다…');
    expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^저장/ })).toBeNull();
    await slowGet.resolve(jsonResponse(200, GET_VALUES));
    expect(await screen.findByRole('textbox', { name: '이름' })).toHaveValue('새 조회의 이름');
    second.unmount();
  });

  it('② 옛 저장 응답이 먼저 오고 새 조회가 실패하면 실패 문구만 보이고 폼이 없다', async () => {
    const { slowPut, slowGet, second } = await leaveDuringSaveAndReopen();

    await slowPut.resolve(jsonResponse(200, PUT_VALUES));
    await slowGet.resolve(errorResponse(500, 'INTERNAL_ERROR'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '프로필을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByRole('textbox', { name: '이름' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^저장/ })).toBeNull();
    second.unmount();
  });

  it('③ 조회로 폼이 열린 뒤 옛 저장 응답이 늦게 와도 폼·저장 기준·안내가 바뀌지 않는다', async () => {
    const { slowPut, slowGet, second } = await leaveDuringSaveAndReopen();
    await slowGet.resolve(jsonResponse(200, GET_VALUES));
    await screen.findByRole('textbox', { name: '이름' });
    type(field('이름'), '새 화면에서 고친 이름');

    await slowPut.resolve(jsonResponse(200, PUT_VALUES));
    await sleep(20);

    expect(field('이름')).toHaveValue('새 화면에서 고친 이름');
    expect(polite()).not.toContain('프로필을 저장했습니다.');
    expect(screen.queryByRole('alert')).toBeNull();
    // 저장 기준은 조회 값이다: 조회 값으로 되돌리면 바뀐 것이 없다(옛 저장 응답이 기준이면 바뀐 것으로 본다).
    type(field('이름'), '새 조회의 이름');
    click(saveButton());
    await waitFor(() => expect(polite()).toContain('바뀐 내용이 없습니다.'));
    expect(putCalls()).toHaveLength(1);
    second.unmount();
  });
});
