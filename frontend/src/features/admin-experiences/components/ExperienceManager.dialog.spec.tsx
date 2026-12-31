import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  FakeExperiences,
  LOGO_URL,
  TEXT,
  button,
  companyField,
  createCalls,
  deferred,
  descriptionField,
  fillCreate,
  installExperienceApis,
  isDisabled,
  listCalls,
  logoField,
  make,
  newClient,
  openCreate,
  openEdit,
  openManager,
  politeText,
  roleField,
  save,
  seed,
  typeInto,
  updateCalls,
  describedBy,
  errorTextsOf,
} from '../../../../test/admin/experiences-harness';
import { FakeMediaApi, mediaItem } from '../../../../test/admin/post-editor-harness';

/**
 * M4-09 ① 선작성: 경력 창의 로고 입력·이미지 선택 창, 요청 중에 닫은 창의 늦은 응답 (지시서 동작 규약 7·8·13).
 * - 로고: group "로고" 안에 입력 "로고 URL"·버튼 "이미지 선택"·"로고 지우기". 미리보기는 이름 "로고 미리보기"(규약 10 통과 값일 때만).
 * - 이미지 선택 창(ImagePickerDialog) 안의 Enter·Esc·닫기는 경력 폼을 제출하거나 경력 창을 닫지 않는다.
 * - 요청 중 닫은 창의 응답은 그 사이 연 다른 창을 닫거나 바꾸지 않는다(기술스택과 같음).
 */

const http = installHttpMock();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin/experiences',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}));

let fake: FakeExperiences;
let media: FakeMediaApi;
let client: QueryClient;
let location: LocationMock;

beforeEach(() => {
  vi.resetModules();
  http.reset();
  installFakeBroadcastChannel();
  Reflect.deleteProperty(navigator, 'locks');
  polyfillDialog();
  location = mockLocation('/admin/experiences');
  fake = new FakeExperiences(seed());
  media = new FakeMediaApi();
  installExperienceApis(http, fake, media);
  client = newClient();
});

afterEach(() => {
  location.restore();
  client.clear();
});

const logoGroup = (dialog: HTMLElement) => within(dialog).getByRole('group', { name: '로고' });
const preview = (dialog: HTMLElement) =>
  within(dialog).queryByRole('img', { name: '로고 미리보기' });
const picker = () => screen.findByRole('dialog', { name: '이미지 선택' });

describe('로고 입력 (규약 8)', () => {
  it('group "로고" 안에 입력 "로고 URL"과 버튼 "이미지 선택"·"로고 지우기"가 있다', async () => {
    await openManager(client);
    const dialog = await openCreate();

    const group = logoGroup(dialog);

    expect(within(group).getByRole('textbox', { name: '로고 URL' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: '이미지 선택' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: '로고 지우기' })).toBeInTheDocument();
  });

  it('값이 비면 미리보기 없이 안내를 보이고 "로고 지우기"는 잠겨 있다', async () => {
    await openManager(client);
    const dialog = await openCreate();

    expect(preview(dialog)).toBeNull();
    expect(within(dialog).getByText(TEXT.logoEmpty)).toBeInTheDocument();
    expect(isDisabled(within(dialog).getByRole('button', { name: '로고 지우기' }))).toBe(true);
  });

  it('값이 있으면 이름 "로고 미리보기"인 이미지를 그리고 안내는 없다', async () => {
    await openManager(client);

    const dialog = await openEdit('Alpha Labs Backend Developer');

    expect(preview(dialog)).toHaveAttribute('src', LOGO_URL);
    expect(preview(dialog)!.className).toMatch(/object-contain/);
    expect(within(dialog).queryByText(TEXT.logoEmpty)).toBeNull();
    expect(isDisabled(within(dialog).getByRole('button', { name: '로고 지우기' }))).toBe(false);
  });

  it('입력 도중의 잘못된 값으로는 이미지를 그리지 않는다', async () => {
    await openManager(client);
    const dialog = await openCreate();

    for (const typing of [
      'h',
      'http',
      'http://',
      'ftp://x.example.com/a.png',
      'javascript:alert(1)',
    ]) {
      typeInto(logoField(dialog), typing);
      expect(preview(dialog), typing).toBeNull();
    }
    typeInto(logoField(dialog), 'https://example.com/logo.png');
    expect(preview(dialog)).toHaveAttribute('src', 'https://example.com/logo.png');
  });

  it('"로고 지우기"는 입력을 비우고 미리보기를 없앤다', async () => {
    await openManager(client);
    const dialog = await openEdit('Alpha Labs Backend Developer');

    fireEvent.click(within(dialog).getByRole('button', { name: '로고 지우기' }));

    expect(logoField(dialog)).toHaveValue('');
    expect(preview(dialog)).toBeNull();
    expect(within(dialog).getByText(TEXT.logoEmpty)).toBeInTheDocument();
  });

  it('"로고 지우기" 뒤 포커스는 꺼진 지우기가 아니라 "이미지 선택"으로 간다 (M4-U7 규약 12)', async () => {
    await openManager(client);
    const dialog = await openEdit('Alpha Labs Backend Developer');

    fireEvent.click(within(dialog).getByRole('button', { name: '로고 지우기' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: '이미지 선택' })).toHaveFocus(),
    );
    expect(within(dialog).getByRole('button', { name: '로고 지우기' })).toBeDisabled();
  });

  it('로고 입력의 오류는 필드 아래에 보이고 aria-describedby로 이어진다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);
    typeInto(logoField(dialog), 'ftp://x.example.com');

    save(dialog);

    expect(logoField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(describedBy(logoField(dialog))).toContain(TEXT.media);
    expect(createCalls(http)).toHaveLength(0);
  });
});

describe('이미지 선택 (규약 8)', () => {
  async function openPicker(dialog: HTMLElement) {
    fireEvent.click(within(logoGroup(dialog)).getByRole('button', { name: '이미지 선택' }));
    return picker();
  }

  it('"이미지 선택"은 이미지 선택 창을 열고 경력 창은 열린 채 남는다', async () => {
    await openManager(client);
    const dialog = await openCreate();

    const chooser = await openPicker(dialog);

    expect(chooser).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
  });

  it('업로드한 이미지를 고르면 URL이 채워지고 선택 창만 닫히며 경력 창과 다른 입력은 그대로다', async () => {
    const item = mediaItem({ originalName: 'my-logo.png' });
    media.items = [item];
    await openManager(client);
    const dialog = await openCreate();
    typeInto(companyField(dialog), '입력 중인 회사');
    const chooser = await openPicker(dialog);

    fireEvent.click(within(chooser).getByRole('tab', { name: '업로드한 이미지' }));
    fireEvent.click(await within(chooser).findByRole('button', { name: 'my-logo.png' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull());
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
    expect(logoField(dialog)).toHaveValue(item.url);
    expect(companyField(dialog)).toHaveValue('입력 중인 회사');
    expect(preview(dialog)).toHaveAttribute('src', item.url);
  });

  it('고른 이미지는 저장하면 logoUrl로 간다', async () => {
    const item = mediaItem({ originalName: 'my-logo.png' });
    media.items = [item];
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);
    const chooser = await openPicker(dialog);
    fireEvent.click(within(chooser).getByRole('tab', { name: '업로드한 이미지' }));
    fireEvent.click(await within(chooser).findByRole('button', { name: 'my-logo.png' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull());

    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    expect(JSON.parse(createCalls(http)[0]!.body!).logoUrl).toBe(item.url);
  });

  it('고르지 않고 선택 창의 "닫기"를 눌러도 경력 폼을 제출하지 않고 경력 창과 입력이 그대로다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '지켜질 회사' });
    const chooser = await openPicker(dialog);

    fireEvent.click(within(chooser).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull());
    expect(createCalls(http)).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
    expect(companyField(dialog)).toHaveValue('지켜질 회사');
    expect(logoField(dialog)).toHaveValue('');
  });

  it('선택 창 안에서 키보드 Enter로 "닫기"를 눌러도 경력 폼을 제출하지 않는다', async () => {
    const user = userEvent.setup();
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '지켜질 회사' });
    const chooser = await openPicker(dialog);
    within(chooser).getByRole('button', { name: '닫기' }).focus();

    await user.keyboard('{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull());
    expect(createCalls(http)).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
  });

  it('선택 창 안의 탭에서 Enter를 눌러도 경력 폼을 제출하지 않는다', async () => {
    const user = userEvent.setup();
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);
    const chooser = await openPicker(dialog);
    within(chooser).getByRole('tab', { name: '업로드한 이미지' }).focus();

    await user.keyboard('{Enter}');

    expect(createCalls(http)).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '이미지 선택' })).toBeInTheDocument();
  });

  it('선택 창이 Esc(취소·닫힘 이벤트)로 닫혀도 경력 창은 닫히지 않고 입력이 그대로다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '지켜질 회사' });
    const chooser = (await openPicker(dialog)) as HTMLDialogElement;

    fireEvent.keyDown(chooser, { key: 'Escape' });
    fireEvent(chooser, new Event('cancel', { bubbles: false, cancelable: true }));
    chooser.close();

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull());
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
    expect(companyField(dialog)).toHaveValue('지켜질 회사');
    expect(createCalls(http)).toHaveLength(0);
  });

  it('경력 창을 취소로 닫으면 그 안의 선택 창 열림 상태도 남지 않는다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    await openPicker(dialog);

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '새 경력' })).toBeNull());
    const again = await openCreate();
    expect(screen.queryByRole('dialog', { name: '이미지 선택' })).toBeNull();
    expect(logoField(again)).toHaveValue('');
  });
});

describe('요청을 시작한 창을 닫은 뒤 응답이 오면 지금 열린 창은 그대로다 (규약 7)', () => {
  async function cancelDialog(title: string) {
    const dialog = screen.queryByRole('dialog', { name: title });
    if (!dialog) return; // 요청을 시작하자마자 창이 닫히는 구현이면 이미 닫혀 있다.
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).toBeNull());
  }

  const stillOpenWith = (title: string, company: string) => {
    const dialog = screen.getByRole('dialog', { name: title });
    expect(companyField(dialog)).toHaveValue(company);
    expect(within(dialog).queryByRole('alert')).toBeNull();
  };

  it('생성 201: 다른 창(편집)을 닫지 않고, 안내·목록은 반영한다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      const created = make(9, ['먼저 만든 회사', '직함'], { sortOrder: 4 });
      fake.items = [...fake.items, created];
      return jsonResponse(201, created);
    };
    await openManager(client);
    const form = await openCreate();
    fillCreate(form, { company: '먼저 만든 회사' });
    save(form);
    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    await cancelDialog('새 경력');
    const edit = await openEdit('Beta Works Developer');
    typeInto(companyField(edit), '편집 중인 회사');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.created));
    expect(await screen.findByText('먼저 만든 회사')).toBeInTheDocument();
    stillOpenWith('경력 편집', '편집 중인 회사');
  });

  it('편집 200: 새 "새 경력" 창을 닫지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      fake.items = fake.items.map((item) => (item.id === 2 ? { ...item, role: 'Lead' } : item));
      return jsonResponse(200, fake.items[1]);
    };
    await openManager(client);
    const edit = await openEdit('Beta Works Developer');
    typeInto(roleField(edit), 'Lead');
    save(edit);
    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    await cancelDialog('경력 편집');
    const form = await openCreate();
    typeInto(companyField(form), '입력 중인 회사');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.saved));
    stillOpenWith('새 경력', '입력 중인 회사');
  });

  it('생성 400: 새 창에 창 안 안내가 들어가지 않는다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return errorResponse(400, 'VALIDATION_FAILED');
    };
    await openManager(client);
    const form = await openCreate();
    fillCreate(form);
    save(form);
    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    await cancelDialog('새 경력');
    const other = await openCreate();
    typeInto(companyField(other), '입력 중인 회사');

    gate.release();
    await waitFor(() => expect(listCalls(http).length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 30));

    stillOpenWith('새 경력', '입력 중인 회사');
  });

  it('편집 500: 새 창 안에 저장 실패 안내가 들어가지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return errorResponse(500, 'INTERNAL_ERROR');
    };
    await openManager(client);
    const edit = await openEdit('Beta Works Developer');
    typeInto(roleField(edit), 'Lead');
    save(edit);
    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    await cancelDialog('경력 편집');
    const form = await openCreate();
    typeInto(companyField(form), '입력 중인 회사');

    gate.release();
    await new Promise((resolve) => setTimeout(resolve, 30));

    stillOpenWith('새 경력', '입력 중인 회사');
    expect(screen.queryByText(TEXT.saveFailed)).toBeNull();
  });

  it('편집 404: 닫은 창의 응답이어도 안내는 표 위에 남고 새 창은 그대로다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return errorResponse(404, 'EXPERIENCE_NOT_FOUND');
    };
    await openManager(client);
    const edit = await openEdit('Beta Works Developer');
    typeInto(roleField(edit), 'Lead');
    save(edit);
    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    await cancelDialog('경력 편집');
    const form = await openCreate();
    typeInto(companyField(form), '입력 중인 회사');

    gate.release();

    expect(await screen.findByText(TEXT.gone)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '새 경력' })).toBeInTheDocument();
    expect(companyField(form)).toHaveValue('입력 중인 회사');
  });

  it('삭제 204: 확인창을 취소한 뒤 연 새 창을 닫지 않고, 목록·안내는 반영한다', async () => {
    const gate = deferred();
    fake.onDelete = async () => {
      await gate.gate;
      fake.items = fake.items.filter((item) => item.id !== 3);
      return new Response(null, { status: 204 });
    };
    await openManager(client);
    fireEvent.click(button('Beta Works Intern 삭제'));
    const confirm = await screen.findByRole('dialog', { name: TEXT.deleteTitle });
    fireEvent.click(within(confirm).getByRole('button', { name: '확인' }));
    await waitFor(() => expect(http.calls.some((call) => call.method === 'DELETE')).toBe(true));
    await cancelDialog(TEXT.deleteTitle);
    const form = await openCreate();
    typeInto(companyField(form), '입력 중인 회사');

    gate.release();

    await waitFor(() => expect(politeText()).toContain(TEXT.deleted));
    expect(screen.queryByText('Intern')).toBeNull();
    stillOpenWith('새 경력', '입력 중인 회사');
    expect(descriptionField(form)).toHaveValue('');
    expect(errorTextsOf(companyField(form))).toEqual([]);
  });
});
