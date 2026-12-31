import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
  installFakeBroadcastChannel,
  installHttpMock,
  jsonResponse,
  mockLocation,
  pendingForever,
  polyfillDialog,
  type LocationMock,
} from '../../../../test/admin/browser-mocks';
import {
  EN_DASH,
  FakeExperiences,
  LIST_PATH,
  LOGO_URL,
  ROW_NAMES,
  TEXT,
  button,
  cellsOfRow,
  conflict,
  confirmIn,
  deferred,
  deleteCalls,
  installExperienceApis,
  isDisabled,
  listCalls,
  make,
  newClient,
  normalized,
  openEdit,
  openManager,
  orderCalls,
  politeText,
  renderManager,
  rowNames,
  seed,
  sleep,
  table,
} from '../../../../test/admin/experiences-harness';
import { FakeMediaApi } from '../../../../test/admin/post-editor-harness';

/**
 * M4-09 ① 선작성: 관리자 경력 화면 ExperienceManager — 목록·표·순서·삭제·캐시 (지시서 동작 규약 1~6·14·15).
 * 생성·편집 창은 ExperienceManager.form.spec.tsx, 이미지 선택·창 닫은 뒤 응답은 ExperienceManager.dialog.spec.tsx.
 * 요청: GET·POST /api/admin/experiences, PATCH /api/admin/experiences/{id}·/order, DELETE /api/admin/experiences/{id}.
 * 클릭·입력은 fireEvent, 네이티브 <dialog>는 polyfillDialog로 열림 속성만 흉내 낸다.
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/experiences',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let fake: FakeExperiences;
let client: QueryClient;
let location: LocationMock;

const redirectedToLogin = () => location.visits.some((visit) => visit.startsWith('/admin/login'));

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/experiences');
  fake = new FakeExperiences(seed());
  installExperienceApis(http, fake, new FakeMediaApi());
  client = newClient();
});

afterEach(() => {
  location.restore();
  client.clear();
});

describe('제목·표 구조 (규약 1·2)', () => {
  it('h1 "경력"과 버튼 "새 경력", 표 위 고정 안내가 있다', async () => {
    await openManager(client);

    expect(screen.getByRole('heading', { level: 1, name: '경력' })).toBeInTheDocument();
    expect(button('새 경력')).toBeInTheDocument();
    expect(screen.getByText(TEXT.guide)).toBeInTheDocument();
  });

  it('GET /api/admin/experiences를 쿠키와 함께 한 번 부르고 쿼리를 붙이지 않는다', async () => {
    await openManager(client);

    expect(listCalls(http)).toHaveLength(1);
    expect(listCalls(http)[0]!.path).toBe(LIST_PATH);
    expect(listCalls(http)[0]!.credentials).toBe('include');
  });

  it('열 머리는 순서·회사와 직함·기간·작업이다(로고·설명 열은 없다) (M4-U5 규약 2)', async () => {
    await openManager(client);

    const heads = within(table())
      .getAllByRole('columnheader')
      .map((head) => head.textContent?.trim());
    expect(heads).toEqual(['순서', '회사와 직함', '기간', '작업']);
    expect(within(table()).queryByText('Alpha Labs Backend Developer 설명')).toBeNull();
  });

  it('제목 줄: h1 "경력"(text-admin-title) 아래 안내 한 줄(text-b5 text-muted)이 있다 (M4-U5 규약 1)', async () => {
    await openManager(client);

    const heading = screen.getByRole('heading', { level: 1, name: '경력' });
    const guide = screen.getByText(TEXT.guide);
    expect(heading.className).toMatch(/(?<![\w:-])text-admin-title\b/);
    expect(guide.className).toMatch(/(?<![\w:-])text-b5\b/);
    expect(guide.className).toMatch(/(?<![\w:-])text-muted\b/);
    expect(heading.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('순서 칸에 1부터 번호가 보이고 버튼은 글자 없는 아이콘 버튼이다 (M4-U5 규약 3·9)', async () => {
    await openManager(client);

    ROW_NAMES.forEach((name, index) => {
      expect(
        within(cellsOfRow(name)[0]!).getByText(String(index + 1), { exact: true }),
      ).toBeInTheDocument();
    });
    for (const label of ['위로 이동', '아래로 이동', '편집', '삭제']) {
      const control = button(`${ROW_NAMES[1]} ${label}`);
      expect(control.textContent?.trim(), label).toBe('');
      expect(control.querySelector('svg'), label).not.toBeNull();
    }
  });

  it('서버 순서 그대로 전체를 한 번에 보인다', async () => {
    await openManager(client);

    expect(rowNames()).toEqual(ROW_NAMES);
  });

  it('기간 칸은 formatPeriod 형식이다: 진행 중("2023.03 – 진행 중")·끝남·같은 달 (M4-U5 규약 8)', async () => {
    await openManager(client);

    expect(normalized(cellsOfRow(ROW_NAMES[0]!)[2]!)).toBe(`2023.03 ${EN_DASH} 진행 중`);
    expect(normalized(cellsOfRow(ROW_NAMES[1]!)[2]!)).toBe(`2021.09 ${EN_DASH} 2023.02`);
    expect(normalized(cellsOfRow(ROW_NAMES[3]!)[2]!)).toBe('2019.05');
  });

  it('진행 중 표시는 StatusTag success이고 끝난 경력에는 없다 (M4-U5 규약 8)', async () => {
    await openManager(client);

    const tag = within(cellsOfRow(ROW_NAMES[0]!)[2]!).getByText('진행 중', { exact: true });
    expect(tag.className).toMatch(/\bbg-status-success-bg\b/);
    expect(within(table()).getAllByText('진행 중')).toHaveLength(1);
  });

  it('같은 회사의 경력 두 개도 버튼 이름으로 구분된다: "<회사> <직함> 위로 이동·아래로 이동·편집·삭제" (규약 3)', async () => {
    await openManager(client);

    for (const row of ROW_NAMES) {
      for (const label of ['위로 이동', '아래로 이동', '편집', '삭제']) {
        expect(button(`${row} ${label}`), `${row} ${label}`).toBeInTheDocument();
      }
    }
    // 회사 이름만으로는 어느 줄인지 알 수 없으므로 그런 이름의 버튼은 없다.
    expect(screen.queryByRole('button', { name: 'Beta Works 편집' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Beta Works 삭제' })).toBeNull();
  });

  it('처음에는 대화상자가 열려 있지 않다', async () => {
    await openManager(client);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('로고 (규약 4, M4-U5 규약 6)', () => {
  it('로고가 있으면 alt=""인 object-contain 이미지로 그린다', async () => {
    await openManager(client);

    const cell = cellsOfRow(ROW_NAMES[0]!)[1]!;
    const image = cell.querySelector('img')!;
    expect(image).toHaveAttribute('src', LOGO_URL);
    expect(image).toHaveAttribute('alt', '');
    expect(image.className).toMatch(/object-contain/);
    expect(cell).not.toHaveTextContent(TEXT.noLogo);
  });

  it('로고가 없으면 이미지 없이 Building2 장식 아이콘을 그리고 "로고 없음"은 스크린리더(sr-only)만 읽는다', async () => {
    await openManager(client);

    const cell = cellsOfRow(ROW_NAMES[1]!)[1]!;
    expect(cell.querySelector('img')).toBeNull();
    const icon = cell.querySelector('svg')!;
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.getAttribute('class') ?? '').toContain('lucide-building-2');
    expect(within(cell).getByText(TEXT.noLogo, { exact: true }).className).toMatch(/\bsr-only\b/);
  });
});

describe('상태 문구 (규약 5)', () => {
  it('불러오는 중에는 role="status"로 안내한다', async () => {
    http.respondWith(() => pendingForever());
    await renderManager(client);

    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);
  });

  it('불러오기 실패(500)는 role="alert"로 안내하고 표는 없다', async () => {
    fake.onList = () => errorResponse(500, 'INTERNAL_ERROR');
    await renderManager(client);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('0개면 "경력이 없습니다."를 보인다', async () => {
    fake.items = [];
    await renderManager(client);

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(button('새 경력')).toBeInTheDocument();
  });

  it('401이면 안내하지 않는다(로그인으로 가는 중)', async () => {
    fake.onList = () => errorResponse(401, 'UNAUTHORIZED');
    await renderManager(client);

    await waitFor(() => expect(listCalls(http).length).toBeGreaterThan(0));
    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(TEXT.loadFailed)).toBeNull();
  });
});

describe('순서 바꾸기 (규약 6)', () => {
  it('첫 줄 "위로"와 끝 줄 "아래로"는 비활성이다', async () => {
    await openManager(client);

    expect(isDisabled(button(`${ROW_NAMES[0]} 위로 이동`))).toBe(true);
    expect(isDisabled(button(`${ROW_NAMES[3]} 아래로 이동`))).toBe(true);
    expect(isDisabled(button(`${ROW_NAMES[1]} 위로 이동`))).toBe(false);
  });

  it('"위로 이동"은 앞 이웃과 바꾼 ids 전체를 CSRF와 함께 보낸다', async () => {
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 위로 이동'));

    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));
    expect(JSON.parse(orderCalls(http)[0]!.body!)).toEqual({ ids: [1, 3, 2, 4] });
    expect(hasCsrfHeader(orderCalls(http)[0]!)).toBe(true);
  });

  it('"아래로 이동"은 뒤 이웃과 바꾼 ids를 보내고 응답 순서로 표를 바꾼다', async () => {
    await openManager(client);

    fireEvent.click(button('Beta Works Developer 아래로 이동'));

    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));
    expect(JSON.parse(orderCalls(http)[0]!.body!)).toEqual({ ids: [1, 3, 2, 4] });
    await waitFor(() =>
      expect(rowNames()).toEqual([
        'Alpha Labs Backend Developer',
        'Beta Works Intern',
        'Beta Works Developer',
        'Gamma Corp Tester',
      ]),
    );
  });

  it('성공 뒤 포커스는 옮긴 경력의 같은 방향 버튼에 남는다', async () => {
    await openManager(client);
    const up = button('Beta Works Intern 위로 이동');
    up.focus();

    fireEvent.click(up);

    await waitFor(() => expect(button('Beta Works Intern 위로 이동')).toHaveFocus());
  });

  it('맨 위로 올라 "위로"가 잠기면 반대 방향("아래로") 버튼에 포커스를 둔다', async () => {
    await openManager(client);
    const up = button('Beta Works Developer 위로 이동');
    up.focus();

    fireEvent.click(up);

    await waitFor(() => expect(rowNames()[0]).toBe('Beta Works Developer'));
    await waitFor(() => expect(button('Beta Works Developer 아래로 이동')).toHaveFocus());
  });

  it('맨 아래로 내려가 "아래로"가 잠기면 "위로" 버튼에 포커스를 둔다', async () => {
    await openManager(client);
    const down = button('Beta Works Intern 아래로 이동');
    down.focus();

    fireEvent.click(down);

    await waitFor(() => expect(rowNames()[3]).toBe('Beta Works Intern'));
    await waitFor(() => expect(button('Beta Works Intern 위로 이동')).toHaveFocus());
  });

  it('요청 중에는 모든 순서 버튼이 잠기고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onOrder = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    await openManager(client);

    fireEvent.click(button('Beta Works Developer 위로 이동'));

    await waitFor(() =>
      expect(isDisabled(button('Alpha Labs Backend Developer 아래로 이동'))).toBe(true),
    );
    for (const name of ROW_NAMES) {
      expect(isDisabled(button(`${name} 위로 이동`)), `${name} 위로`).toBe(true);
      expect(isDisabled(button(`${name} 아래로 이동`)), `${name} 아래로`).toBe(true);
    }
    fireEvent.click(button('Beta Works Intern 위로 이동'));
    expect(orderCalls(http)).toHaveLength(1);
    gate.release();
    await waitFor(() =>
      expect(isDisabled(button('Alpha Labs Backend Developer 아래로 이동'))).toBe(false),
    );
  });

  it('409 EXPERIENCE_ORDER_OUTDATED: 응답 items로 표를 바꾸고 role="alert"로 안내한다', async () => {
    const latest = [
      make(9, ['새로 생긴 회사', '새 직함']),
      make(1, ['Alpha Labs', 'Backend Developer']),
    ];
    // 실제 서버처럼 409의 items와 뒤따르는 재조회가 같은 최신 목록을 준다(규약 15: 409도 다시 불러온다).
    fake.onOrder = () => {
      fake.items = latest;
      return conflict('EXPERIENCE_ORDER_OUTDATED', { items: latest });
    };
    await openManager(client);
    // 재조회를 붙잡아 items를 바로 쓰는지 본다.
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };

    fireEvent.click(button('Beta Works Developer 위로 이동'));

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.orderOutdated);
    await waitFor(() =>
      expect(rowNames()).toEqual(['새로 생긴 회사 새 직함', 'Alpha Labs Backend Developer']),
    );
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));
    gate.release();
    await sleep(30);
    expect(rowNames()).toEqual(['새로 생긴 회사 새 직함', 'Alpha Labs Backend Developer']);
  });

  it('그 밖의 실패(500)는 안내만 하고 표는 그대로이며 버튼은 다시 켜진다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);

    fireEvent.click(button('Beta Works Developer 위로 이동'));

    expect(await screen.findByText(TEXT.orderFailed)).toBeInTheDocument();
    expect(rowNames()).toEqual(ROW_NAMES);
    expect(isDisabled(button('Beta Works Developer 위로 이동'))).toBe(false);
  });

  it('401이면 로그인으로 보내는 중이므로 실패를 안내하지 않는다', async () => {
    fake.onOrder = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);

    fireEvent.click(button('Beta Works Developer 위로 이동'));

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.orderFailed)).toBeNull();
    expect(screen.queryByText(TEXT.orderOutdated)).toBeNull();
  });

  it('순서 성공 뒤 목록 GET이 늦어도 표는 응답 순서이고, 이어서 옮기면 그 순서로 ids를 보낸다 (규약 15)', async () => {
    await openManager(client);
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };

    fireEvent.click(button('Beta Works Intern 위로 이동'));
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));

    await waitFor(() => expect(rowNames()[1]).toBe('Beta Works Intern'));
    expect(isDisabled(button('Gamma Corp Tester 위로 이동'))).toBe(false);
    fireEvent.click(button('Gamma Corp Tester 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(2));
    expect(JSON.parse(orderCalls(http)[1]!.body!)).toEqual({ ids: [1, 3, 4, 2] });
    gate.release();
  });
});

describe('삭제 (규약 14)', () => {
  it('확인창(제목·설명)을 보이고 요청은 아직 없다', async () => {
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));

    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    expect(normalized(dialog)).toContain(
      '"Beta Works Intern" 경력을 삭제합니다. 되돌릴 수 없습니다.',
    );
    expect(deleteCalls(http)).toHaveLength(0);
  });

  it('확인하면 같은 회사의 다른 경력이 아니라 고른 경력의 id로 DELETE를 CSRF와 함께 보낸다', async () => {
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(deleteCalls(http)).toHaveLength(1));
    expect(deleteCalls(http)[0]!.path).toBe('/api/admin/experiences/3');
    expect(hasCsrfHeader(deleteCalls(http)[0]!)).toBe(true);
  });

  it('응답을 기다리는 동안 확인을 여러 번 눌러도 DELETE는 한 번이고 확인은 잠긴다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      fake.items = fake.items.filter((item) => item.id !== 3);
      return new Response(null, { status: 204 });
    };
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });

    fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));
    await waitFor(() => expect(deleteCalls(http)).toHaveLength(1));
    fireEvent.click(within(dialog).getByRole('button', { name: '확인' }));

    expect(isDisabled(within(dialog).getByRole('button', { name: '확인' }))).toBe(true);
    expect(deleteCalls(http)).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('같은 틱에 확인을 두 번 눌러도(버튼이 아직 잠기기 전) DELETE는 한 번이다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      fake.items = fake.items.filter((item) => item.id !== 3);
      return new Response(null, { status: 204 });
    };
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    const confirm = within(dialog).getByRole('button', { name: '확인' });

    act(() => {
      confirm.click();
      confirm.click();
    });
    await sleep(30);

    expect(deleteCalls(http)).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('취소하면 요청이 없다', async () => {
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 삭제'));
    const dialog = await screen.findByRole('dialog', { name: TEXT.deleteTitle });

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteCalls(http)).toHaveLength(0);
  });

  it('204: 닫히고 "경력을 삭제했습니다."를 보이며 그 줄만 사라지고 목록을 다시 불러온다', async () => {
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowNames()).toEqual([ROW_NAMES[0], ROW_NAMES[1], ROW_NAMES[3]]);
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));
  });

  it('404: 닫고 "이미 삭제된 경력입니다."를 role="alert"로 알리며 목록을 다시 불러온다', async () => {
    fake.onDelete = () => errorResponse(404, 'EXPERIENCE_NOT_FOUND');
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.gone);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));
  });

  it('500: 안내를 role="alert"로 보이고 줄은 남는다', async () => {
    fake.onDelete = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.deleteFailed);
    expect(rowNames()).toEqual(ROW_NAMES);
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onDelete = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(screen.queryByText(TEXT.deleteFailed)).toBeNull();
    expect(screen.queryByText(TEXT.gone)).toBeNull();
  });

  it('삭제 성공 뒤 목록 GET이 늦어도 줄이 바로 사라지고, 순서를 옮기면 ids에 지운 id가 없다 (규약 15)', async () => {
    await openManager(client);
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));

    await waitFor(() => expect(rowNames()).toEqual([ROW_NAMES[0], ROW_NAMES[1], ROW_NAMES[3]]));
    fireEvent.click(button('Gamma Corp Tester 위로 이동'));
    await waitFor(() => expect(orderCalls(http)).toHaveLength(1));
    expect(JSON.parse(orderCalls(http)[0]!.body!)).toEqual({ ids: [1, 4, 2] });
    gate.release();
  });

  it('마지막 한 개를 지우면 목록 GET이 늦어도 "경력이 없습니다."가 보인다', async () => {
    fake.items = [make(1, ['Alpha Labs', 'Backend Developer'])];
    await openManager(client);
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };

    fireEvent.click(button('Alpha Labs Backend Developer 삭제'));
    await confirmIn(TEXT.deleteTitle);

    expect(await screen.findByText(TEXT.empty)).toBeInTheDocument();
    gate.release();
  });
});

describe('안내 지우기 (규약 15)', () => {
  it('순서 실패 안내는 다음 동작(삭제 확인창 열기)을 시작하면 지운다', async () => {
    fake.onOrder = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    fireEvent.click(button('Beta Works Developer 위로 이동'));
    expect(await screen.findByText(TEXT.orderFailed)).toBeInTheDocument();

    fireEvent.click(button('Beta Works Intern 삭제'));

    await waitFor(() => expect(screen.queryByText(TEXT.orderFailed)).toBeNull());
  });

  it('삭제 성공 안내는 다음 순서 동작을 시작하면 지운다', async () => {
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);
    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));

    fireEvent.click(button('Gamma Corp Tester 위로 이동'));

    await waitFor(() => expect(politeText()).not.toContain(TEXT.deleted));
  });

  it('성공 안내는 role="alert"가 아니라 aria-live="polite"에 있다', async () => {
    await openManager(client);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('쿼리 키 (규약 15)', () => {
  it('["admin","experiences"]에 목록을 담고, 삭제 뒤 다른 쿼리는 무효화하지 않는다', async () => {
    client.setQueryData(['admin', 'posts', 'list', 1], { items: [] });
    await openManager(client);
    expect(client.getQueryData(['admin', 'experiences'])).toEqual(fake.items);

    fireEvent.click(button('Beta Works Intern 삭제'));
    await confirmIn(TEXT.deleteTitle);

    await waitFor(() => expect(listCalls(http)).toHaveLength(2));
    expect(client.getQueryState(['admin', 'posts', 'list', 1])?.isInvalidated).toBe(false);
  });
});

describe('편집 창 진입 (규약 3)', () => {
  it('같은 회사 둘 중 "Beta Works Intern 편집"은 그 줄의 값으로 창을 연다', async () => {
    await openManager(client);

    const dialog = await openEdit('Beta Works Intern');

    expect(within(dialog).getByRole('textbox', { name: '직함' })).toHaveValue('Intern');
  });
});
