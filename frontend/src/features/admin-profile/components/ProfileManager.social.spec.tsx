import type { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import { FakeMediaApi } from '../../../../test/admin/post-editor-harness';
import {
  button,
  click,
  errorTextsOf,
  FakeProfileServer,
  field,
  group,
  installProfileApis,
  isDisabled,
  LINKS,
  makeProfile,
  newClient,
  openManager,
  PROFILE_PATH,
  putBody,
  saveButton,
  TEXT,
  type,
  waitForCalls,
  type SocialType,
} from '../../../../test/admin/profile-harness';

/**
 * M4-08b ① 선작성: 관리자 프로필 화면 ProfileManager — 소셜 링크 (지시서 동작 규약 13·14).
 * - group "소셜 링크". 줄마다 선택 상자 "<n>번째 링크 종류"(GitHub·LinkedIn·X·YouTube·웹사이트), 입력 "<n>번째 링크 URL", 버튼 "<n>번째 링크 삭제".
 * - "링크 추가"(새 줄은 GitHub·빈 주소)는 10개면 잠기고 안내를 보인다. 같은 종류 여러 개 가능. 순서 바꾸기 버튼 없음.
 * - 포커스: 추가 → 새 줄의 종류, 삭제 → 그 자리에 온 줄의 삭제 버튼(없으면 마지막 줄, 줄이 없으면 "링크 추가").
 * - 삭제해도 다른 줄의 값·오류가 섞이지 않는다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/profile',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

const TYPE_LABELS: Record<SocialType, string> = {
  github: 'GitHub',
  linkedin: 'LinkedIn',
  x: 'X',
  youtube: 'YouTube',
  website: '웹사이트',
};
const MAX_LINKS = 10;

let server: FakeProfileServer;
let client: QueryClient;
let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/profile');
  server = new FakeProfileServer(makeProfile({ socialLinks: [...LINKS] }));
  installProfileApis(http, server, new FakeMediaApi());
  client = newClient();
});

afterEach(() => {
  location.restore();
  client.clear();
});

const putCalls = () => http.callsTo(PROFILE_PATH, 'PUT');
const kind = (n: number) =>
  screen.getByRole('combobox', { name: `${n}번째 링크 종류` }) as HTMLSelectElement;
const urlOf = (n: number) =>
  screen.getByRole('textbox', { name: `${n}번째 링크 URL` }) as HTMLInputElement;
const removeButton = (n: number) => button(`${n}번째 링크 삭제`);
const rowCount = () => screen.queryAllByRole('textbox', { name: /^\d+번째 링크 URL$/ }).length;
const addLinks = (count: number) => {
  for (let index = 0; index < count; index += 1) click(button('링크 추가'));
};
const links = () => group('소셜 링크');

describe('소셜 링크 줄 (규약 13)', () => {
  it('group "소셜 링크" 안에 줄마다 종류·URL·삭제가 서버 순서대로 있다', async () => {
    await openManager(client);

    expect(rowCount()).toBe(3);
    expect(kind(1)).toHaveValue('github');
    expect(kind(2)).toHaveValue('linkedin');
    expect(kind(3)).toHaveValue('website');
    expect(urlOf(1)).toHaveValue(LINKS[0].url);
    expect(urlOf(3)).toHaveValue(LINKS[2].url);
    expect(within(links()).getByRole('button', { name: '1번째 링크 삭제' })).toBeInTheDocument();
    expect(within(links()).getByRole('button', { name: '링크 추가' })).toBeInTheDocument();
  });

  it('종류 선택 상자는 GitHub·LinkedIn·X·YouTube·웹사이트 다섯 개를 보인다', async () => {
    await openManager(client);

    const options = within(kind(1)).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(Object.values(TYPE_LABELS));
    expect(options.map((option) => (option as HTMLOptionElement).value)).toEqual(
      Object.keys(TYPE_LABELS),
    );
  });

  it('소셜 링크가 없으면 줄이 없고 "링크 추가"만 있다', async () => {
    server.profile = makeProfile({ socialLinks: [] });

    await openManager(client);

    expect(rowCount()).toBe(0);
    expect(button('링크 추가')).toBeInTheDocument();
    expect(screen.queryByText(TEXT.socialLimit)).toBeNull();
  });

  it('순서를 바꾸는 버튼은 없다', async () => {
    await openManager(client);

    expect(screen.queryByRole('button', { name: /위로|아래로|이동/ })).toBeNull();
  });

  it('종류를 바꾸고 주소를 고쳐 저장하면 줄 순서 그대로 나간다', async () => {
    await openManager(client);

    type(kind(2), 'x');
    type(urlOf(2), 'https://x.com/example');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).socialLinks).toEqual([
      LINKS[0],
      { type: 'x', url: 'https://x.com/example' },
      LINKS[2],
    ]);
  });

  it('같은 종류를 여러 개 넣을 수 있다', async () => {
    await openManager(client);

    type(kind(3), 'github');
    type(urlOf(3), 'https://github.com/second');
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).socialLinks).toEqual([
      LINKS[0],
      LINKS[1],
      { type: 'github', url: 'https://github.com/second' },
    ]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('링크 추가 (규약 13·14)', () => {
  it('새 줄은 GitHub·빈 주소이고 포커스가 새 줄의 종류로 간다', async () => {
    await openManager(client);

    click(button('링크 추가'));

    expect(rowCount()).toBe(4);
    expect(kind(4)).toHaveValue('github');
    expect(urlOf(4)).toHaveValue('');
    expect(kind(4)).toHaveFocus();
  });

  it('줄이 없던 곳에 추가해도 포커스는 새 줄의 종류다', async () => {
    server.profile = makeProfile({ socialLinks: [] });
    await openManager(client);

    click(button('링크 추가'));

    expect(kind(1)).toHaveFocus();
  });

  it('빈 주소인 새 줄을 그대로 저장하면 그 줄 아래 오류를 보이고 요청하지 않는다', async () => {
    await openManager(client);
    click(button('링크 추가'));

    click(saveButton());

    await waitFor(() => expect(urlOf(4)).toHaveAttribute('aria-invalid', 'true'));
    expect(errorTextsOf(urlOf(4))).toContain(TEXT.link);
    expect(urlOf(4)).toHaveFocus();
    expect(putCalls()).toEqual([]);
  });

  it('10개가 되면 "링크 추가"가 잠기고 안내를 보인다, 9개까지는 안내가 없다', async () => {
    server.profile = makeProfile({ socialLinks: [] });
    await openManager(client);

    addLinks(MAX_LINKS - 1);
    expect(isDisabled(button('링크 추가'))).toBe(false);
    expect(screen.queryByText(TEXT.socialLimit)).toBeNull();

    click(button('링크 추가'));

    expect(rowCount()).toBe(MAX_LINKS);
    expect(isDisabled(button('링크 추가'))).toBe(true);
    expect(screen.getByText(TEXT.socialLimit)).toBeInTheDocument();
    click(button('링크 추가'));
    expect(rowCount()).toBe(MAX_LINKS);
  });

  it('10개에서 하나 지우면 다시 추가할 수 있고 안내가 사라진다', async () => {
    server.profile = makeProfile({ socialLinks: [] });
    await openManager(client);
    addLinks(MAX_LINKS);

    click(removeButton(5));

    expect(rowCount()).toBe(MAX_LINKS - 1);
    expect(isDisabled(button('링크 추가'))).toBe(false);
    expect(screen.queryByText(TEXT.socialLimit)).toBeNull();
  });
});

describe('링크 삭제 (규약 14)', () => {
  it('삭제하면 줄 번호가 다시 매겨지고 남은 줄의 값은 그대로다', async () => {
    await openManager(client);

    click(removeButton(1));

    expect(rowCount()).toBe(2);
    expect(kind(1)).toHaveValue('linkedin');
    expect(urlOf(1)).toHaveValue(LINKS[1].url);
    expect(kind(2)).toHaveValue('website');
    expect(urlOf(2)).toHaveValue(LINKS[2].url);
  });

  it('가운데 줄을 지우면 그 자리에 온 줄의 삭제 버튼으로 포커스가 간다', async () => {
    await openManager(client);

    click(removeButton(2));

    expect(removeButton(2)).toHaveFocus();
    expect(urlOf(2)).toHaveValue(LINKS[2].url);
  });

  it('첫 줄을 지워도 그 자리(1번째)의 삭제 버튼으로 간다', async () => {
    await openManager(client);

    click(removeButton(1));

    expect(removeButton(1)).toHaveFocus();
  });

  it('마지막 줄을 지우면 새 마지막 줄의 삭제 버튼으로 간다', async () => {
    await openManager(client);

    click(removeButton(3));

    expect(removeButton(2)).toHaveFocus();
  });

  it('하나뿐인 줄을 지우면 "링크 추가"로 간다', async () => {
    server.profile = makeProfile({ socialLinks: [LINKS[0]] });
    await openManager(client);

    click(removeButton(1));

    expect(rowCount()).toBe(0);
    expect(button('링크 추가')).toHaveFocus();
  });

  it('모두 지우고 저장하면 socialLinks가 빈 배열로 나간다', async () => {
    await openManager(client);

    click(removeButton(1));
    click(removeButton(1));
    click(removeButton(1));
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).socialLinks).toEqual([]);
  });

  it('지우고 저장하면 남은 줄만 순서대로 나간다', async () => {
    await openManager(client);

    click(removeButton(2));
    click(saveButton());

    await waitForCalls(http, 'PUT', 1);
    expect(putBody(putCalls()[0]!).socialLinks).toEqual([LINKS[0], LINKS[2]]);
  });
});

describe('소셜 링크 오류 (규약 8·9·14)', () => {
  const rowsWithOneBad = async () => {
    await openManager(client);
    type(urlOf(2), 'ftp://bad.example.com');
    click(saveButton());
    await waitFor(() => expect(urlOf(2)).toHaveAttribute('aria-invalid', 'true'));
  };

  it('잘못된 줄에만 오류를 보이고 aria-describedby로 잇고 그 줄로 포커스를 옮긴다', async () => {
    await rowsWithOneBad();

    expect(errorTextsOf(urlOf(2))).toContain(TEXT.link);
    expect(urlOf(1)).not.toHaveAttribute('aria-invalid', 'true');
    expect(urlOf(3)).not.toHaveAttribute('aria-invalid', 'true');
    expect(urlOf(2)).toHaveFocus();
    expect(putCalls()).toEqual([]);
  });

  it('오류가 두 줄이면 위쪽 줄로 포커스가 가고, 화면 앞쪽 필드 오류가 있으면 그쪽이 먼저다', async () => {
    await openManager(client);
    type(urlOf(1), '');
    type(urlOf(3), '/uploads/a.png');
    click(saveButton());
    await waitFor(() => expect(urlOf(3)).toHaveAttribute('aria-invalid', 'true'));
    expect(urlOf(1)).toHaveFocus();

    type(field('이메일'), 'x');
    click(saveButton());
    await waitFor(() => expect(field('이메일')).toHaveFocus());
  });

  it('소셜 링크 주소는 /uploads/ 경로를 받지 않는다(http(s)만)', async () => {
    await openManager(client);

    type(urlOf(1), '/uploads/2026/12/a.png');
    click(saveButton());

    await waitFor(() => expect(urlOf(1)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText(TEXT.link)).toBeInTheDocument();
  });

  it('고치면 그 줄의 오류만 지운다', async () => {
    await openManager(client);
    type(urlOf(1), '');
    type(urlOf(3), 'ftp://x');
    click(saveButton());
    await waitFor(() => expect(urlOf(3)).toHaveAttribute('aria-invalid', 'true'));

    type(urlOf(1), 'https://example.com/ok');

    expect(urlOf(1)).not.toHaveAttribute('aria-invalid', 'true');
    expect(urlOf(3)).toHaveAttribute('aria-invalid', 'true');
  });

  it('오류가 있는 줄 위의 줄을 지워도 오류는 그 줄을 따라간다(다른 줄과 섞이지 않는다)', async () => {
    await rowsWithOneBad();

    click(removeButton(1));

    expect(urlOf(1)).toHaveValue('ftp://bad.example.com');
    expect(urlOf(1)).toHaveAttribute('aria-invalid', 'true');
    expect(errorTextsOf(urlOf(1))).toContain(TEXT.link);
    expect(urlOf(2)).toHaveValue(LINKS[2].url);
    expect(urlOf(2)).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('오류가 있는 줄 아래의 줄을 지워도 그 줄의 오류는 그대로다', async () => {
    await rowsWithOneBad();

    click(removeButton(3));

    expect(urlOf(2)).toHaveAttribute('aria-invalid', 'true');
    expect(urlOf(1)).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('오류가 있는 줄 자체를 지우면 오류도 사라지고 남은 줄에 번지지 않는다', async () => {
    await rowsWithOneBad();

    click(removeButton(2));

    expect(rowCount()).toBe(2);
    expect(urlOf(1)).not.toHaveAttribute('aria-invalid', 'true');
    expect(urlOf(2)).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(TEXT.link)).toBeNull();
    click(saveButton());
    await waitForCalls(http, 'PUT', 1);
  });
});
