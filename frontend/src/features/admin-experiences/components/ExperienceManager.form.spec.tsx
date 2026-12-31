import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  hasCsrfHeader,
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
  bodyOf,
  button,
  companyField,
  createCalls,
  currentBox,
  deferred,
  descriptionField,
  endedField,
  errorTextsOf,
  fillCreate,
  installExperienceApis,
  isDisabled,
  listCalls,
  logoField,
  newClient,
  openCreate,
  openEdit,
  openManager,
  politeText,
  roleField,
  rowNames,
  save,
  sleep,
  seed,
  startedField,
  typeInto,
  updateCalls,
  describedBy,
  type Experience,
} from '../../../../test/admin/experiences-harness';
import { FakeMediaApi } from '../../../../test/admin/post-editor-harness';

/**
 * M4-09 ① 선작성: 관리자 경력 화면의 생성·편집 창 (지시서 동작 규약 7·9~13).
 * 필드 순서: 회사·직함·로고·시작일·종료일·현재 진행 중(체크박스)·설명. 버튼 "취소"·"저장".
 * jsdom의 date 입력은 달력에 없는 값(2025-02-30)을 비워 버리므로, 날짜 값 자체의 검사는 experience-form.spec.ts가 맡고
 * 여기서는 화면이 그 결과를 필드 아래·포커스·요청 여부로 보여 주는지를 본다.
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
const patchBody = () => bodyOf(updateCalls(http)[0]!);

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

describe('새 경력 창 구조 (규약 7·8·9)', () => {
  it('"새 경력"을 누르면 모달이 열리고 필드가 회사·직함·로고·시작일·종료일·현재 진행 중·설명 순서로 있다', async () => {
    await openManager(client);

    const dialog = await openCreate();

    const controls = [
      companyField(dialog),
      roleField(dialog),
      logoField(dialog),
      startedField(dialog),
      endedField(dialog),
      currentBox(dialog),
      descriptionField(dialog),
    ];
    for (let index = 1; index < controls.length; index += 1) {
      const before = controls[index - 1]!;
      const after = controls[index]!;
      expect(
        before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
        `${index}번째 필드 순서`,
      ).toBeTruthy();
    }
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '저장' })).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: '로고' })).toBeInTheDocument();
  });

  it('시작일·종료일은 type="date"이고 설명은 textarea다', async () => {
    await openManager(client);

    const dialog = await openCreate();

    expect(startedField(dialog)).toHaveAttribute('type', 'date');
    expect(endedField(dialog)).toHaveAttribute('type', 'date');
    expect(descriptionField(dialog).tagName).toBe('TEXTAREA');
  });

  it('도움말 "공개 화면에는 연.월만 보입니다."가 시작일의 aria-describedby로 이어진다', async () => {
    await openManager(client);

    const dialog = await openCreate();

    expect(describedBy(startedField(dialog))).toContain(TEXT.periodHelp);
  });

  it('새 경력은 "현재 진행 중"이 꺼져 있고 종료일이 열려 있다', async () => {
    await openManager(client);

    const dialog = await openCreate();

    expect(currentBox(dialog).checked).toBe(false);
    expect(endedField(dialog).disabled).toBe(false);
  });

  it('"취소"는 요청 없이 닫고, 다시 열면 이전 입력이 남아 있지 않다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    typeInto(companyField(dialog), '쓰다 만 회사');

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createCalls(http)).toHaveLength(0);
    const again = await openCreate();
    expect(companyField(again)).toHaveValue('');
  });
});

describe('현재 진행 중 (규약 9)', () => {
  it('켜면 종료일 입력이 잠기고 비어 보인다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    typeInto(endedField(dialog), '2024-06-30');

    fireEvent.click(currentBox(dialog));

    expect(currentBox(dialog).checked).toBe(true);
    expect(endedField(dialog).disabled).toBe(true);
    expect(endedField(dialog)).toHaveValue('');
  });

  it('껐다 켜면 켜기 전에 입력했던 종료일이 돌아온다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    typeInto(endedField(dialog), '2024-06-30');
    fireEvent.click(currentBox(dialog));

    fireEvent.click(currentBox(dialog));

    expect(endedField(dialog).disabled).toBe(false);
    expect(endedField(dialog)).toHaveValue('2024-06-30');
  });

  it('편집에서 종료일이 null이면 켜져 있고, 있으면 꺼져 있고 그 값이 보인다', async () => {
    await openManager(client);

    const current = await openEdit('Alpha Labs Backend Developer');
    expect(currentBox(current).checked).toBe(true);
    expect(endedField(current).disabled).toBe(true);
    fireEvent.click(within(current).getByRole('button', { name: '취소' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const ended = await openEdit('Beta Works Developer');
    expect(currentBox(ended).checked).toBe(false);
    expect(endedField(ended)).toHaveValue('2023-02-28');
  });

  it('켜고 새 경력을 저장하면 종료일 없이(null) 보낸다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { endedOn: '2024-06-30' });
    fireEvent.click(currentBox(dialog));

    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    expect(bodyOf(createCalls(http)[0]!).endedOn ?? null).toBeNull();
  });

  it('켜 둔 채 종료일을 입력했던 값이 잘못돼도 막지 않는다', async () => {
    // 응답을 붙잡아 창이 열려 있는 동안 오류 표시를 본다(바로 닫히면 떨어진 창을 보게 된다).
    const gate = deferred();
    fake.onCreate = async (call) => {
      await gate.gate;
      return jsonResponse(201, { ...seed()[0]!, id: 9, ...bodyOf(call) });
    };
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { startedOn: '2024-06-30', endedOn: '2024-01-01' });

    fireEvent.click(currentBox(dialog));
    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    expect(errorTextsOf(endedField(dialog))).toEqual([]);
    expect(bodyOf(createCalls(http)[0]!).endedOn ?? null).toBeNull();
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('입력 검사: 보내기 전에 막는다 (규약 10·11)', () => {
  it('빈 폼은 요청하지 않고 필수 필드마다 문구를 필드 아래에 보인다', async () => {
    await openManager(client);
    const dialog = await openCreate();

    save(dialog);

    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(companyField(dialog))).toEqual([TEXT.company]);
    expect(errorTextsOf(roleField(dialog))).toEqual([TEXT.role]);
    expect(errorTextsOf(startedField(dialog))).toContain(TEXT.startedOn);
    expect(errorTextsOf(endedField(dialog))).toContain(TEXT.endedOnRequired);
    expect(errorTextsOf(descriptionField(dialog))).toEqual([TEXT.description]);
    expect(dialog).toBeInTheDocument();
  });

  it('오류 필드는 aria-invalid이고 aria-describedby로 오류 문구와 이어진다', async () => {
    await openManager(client);
    const dialog = await openCreate();

    save(dialog);

    expect(companyField(dialog)).toHaveAttribute('aria-invalid', 'true');
    expect(describedBy(companyField(dialog))).toContain(TEXT.company);
    expect(logoField(dialog)).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('첫 오류 필드로 포커스를 옮긴다: 회사 → 직함 → 로고 → 시작일 → 설명', async () => {
    await openManager(client);
    const dialog = await openCreate();
    save(dialog);
    await waitFor(() => expect(companyField(dialog)).toHaveFocus());

    typeInto(companyField(dialog), '회사');
    save(dialog);
    await waitFor(() => expect(roleField(dialog)).toHaveFocus());

    typeInto(roleField(dialog), '직함');
    typeInto(logoField(dialog), 'ftp://bad.example.com/a.png');
    save(dialog);
    await waitFor(() => expect(logoField(dialog)).toHaveFocus());

    typeInto(logoField(dialog), '');
    save(dialog);
    await waitFor(() => expect(startedField(dialog)).toHaveFocus());

    typeInto(startedField(dialog), '2024-01-01');
    typeInto(endedField(dialog), '2024-02-01');
    save(dialog);
    await waitFor(() => expect(descriptionField(dialog)).toHaveFocus());
  });

  it('필드를 고치면 그 필드의 오류만 지운다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    save(dialog);

    typeInto(companyField(dialog), '회사');

    expect(errorTextsOf(companyField(dialog))).toEqual([]);
    expect(companyField(dialog)).not.toHaveAttribute('aria-invalid', 'true');
    expect(errorTextsOf(roleField(dialog))).toEqual([TEXT.role]);
    expect(errorTextsOf(descriptionField(dialog))).toEqual([TEXT.description]);
  });

  it('시작일·종료일·현재 진행 중 가운데 하나를 고치면 종료일 오류도 지운다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { startedOn: '2024-06-30', endedOn: '2024-01-01' });
    save(dialog);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnBefore]);

    typeInto(startedField(dialog), '2023-01-01');
    expect(errorTextsOf(endedField(dialog))).toEqual([]);

    typeInto(startedField(dialog), '2024-06-30');
    save(dialog);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnBefore]);
    typeInto(endedField(dialog), '2024-12-31');
    expect(errorTextsOf(endedField(dialog))).toEqual([]);

    typeInto(endedField(dialog), '2024-01-01');
    save(dialog);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnBefore]);
    fireEvent.click(currentBox(dialog));
    expect(errorTextsOf(endedField(dialog))).toEqual([]);
  });

  it('종료일 < 시작일은 "종료일은 시작일보다 빠를 수 없습니다."이고 요청하지 않는다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { startedOn: '2024-06-30', endedOn: '2024-06-29' });

    save(dialog);

    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnBefore]);
  });

  it('종료일이 시작일과 같은 날이면 된다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { startedOn: '2024-06-30', endedOn: '2024-06-30' });

    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
  });

  it('진행 중이 아닌데 종료일이 비면 "종료일을 입력하거나 현재 진행 중을 선택해 주세요."다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);
    typeInto(endedField(dialog), '');

    save(dialog);

    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnRequired]);
  });

  it('시작일이 비면 시작일 문구만 보이고 종료일은 앞뒤 비교를 하지 않는다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { endedOn: '2020-01-01' });
    typeInto(startedField(dialog), '');

    save(dialog);

    expect(errorTextsOf(startedField(dialog))).toContain(TEXT.startedOn);
    expect(errorTextsOf(endedField(dialog))).toEqual([]);
  });

  it('공백뿐인 회사·직함·설명은 막고, 앞뒤 공백은 뺀 값으로 보낸다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '   ', role: '\t', description: '  \n ' });
    save(dialog);
    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(companyField(dialog))).toEqual([TEXT.company]);

    fillCreate(dialog, { company: '  회사  ', role: ' 직함 ', description: '  설명\n둘째 줄  ' });
    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    expect(bodyOf(createCalls(http)[0]!)).toMatchObject({
      company: '회사',
      role: '직함',
      description: '설명\n둘째 줄',
    });
  });

  it('회사 100자는 보내고 101자는 막는다(이모지는 1자)', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '😀'.repeat(101) });
    save(dialog);
    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(companyField(dialog))).toEqual([TEXT.company]);

    typeInto(companyField(dialog), '😀'.repeat(100));
    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
  });

  it('설명 5000자는 보내고 5001자는 막는다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { description: 'a'.repeat(5001) });
    save(dialog);
    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(descriptionField(dialog))).toEqual([TEXT.description]);

    typeInto(descriptionField(dialog), 'a'.repeat(5000));
    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
  });

  it.each(['ftp://example.com/a.png', 'example.com/a.png', '/other/a.png', 'javascript:alert(1)'])(
    '잘못된 로고 주소 %s는 프로필 아바타와 같은 문구로 막는다',
    async (value) => {
      await openManager(client);
      const dialog = await openCreate();
      fillCreate(dialog);
      typeInto(logoField(dialog), value);

      save(dialog);

      expect(createCalls(http)).toHaveLength(0);
      expect(errorTextsOf(logoField(dialog))).toEqual([TEXT.media]);
    },
  );

  it('로고 주소 500자는 보내고 501자는 막는다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);
    typeInto(logoField(dialog), `https://example.com/${'a'.repeat(481)}`);
    save(dialog);
    expect(createCalls(http)).toHaveLength(0);
    expect(errorTextsOf(logoField(dialog))).toEqual([TEXT.media]);

    typeInto(logoField(dialog), `https://example.com/${'a'.repeat(480)}`);
    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
  });
});

describe('생성 보내기 (규약 12·13)', () => {
  it('값을 채워 저장하면 POST로 전체를 CSRF와 함께 보낸다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, {
      company: '새 회사',
      role: '새 직함',
      startedOn: '2024-01-01',
      endedOn: '2024-06-30',
      description: '새 설명',
    });
    typeInto(logoField(dialog), '/uploads/2026/12/new.png');

    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    expect(hasCsrfHeader(createCalls(http)[0]!)).toBe(true);
    expect(bodyOf(createCalls(http)[0]!)).toEqual({
      company: '새 회사',
      role: '새 직함',
      startedOn: '2024-01-01',
      endedOn: '2024-06-30',
      logoUrl: '/uploads/2026/12/new.png',
      description: '새 설명',
    });
  });

  it('로고를 비우면 logoUrl을 보내지 않거나 null로 보낸다(값이 아니다)', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);

    save(dialog);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    expect(bodyOf(createCalls(http)[0]!).logoUrl ?? null).toBeNull();
  });

  it('201: 창이 닫히고 "경력을 추가했습니다."를 aria-live="polite"로 보이며 새 줄이 맨 아래에 나타난다', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '새 회사', role: '새 직함' });

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(politeText()).toContain(TEXT.created);
    expect(rowNames().at(-1)).toBe('새 회사 새 직함');
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));
  });

  it('요청 중에는 "저장"이 잠기고 두 번 눌러도 요청은 한 번이다', async () => {
    const gate = deferred();
    fake.onCreate = async () => {
      await gate.gate;
      return jsonResponse(201, { ...seed()[0]!, id: 9, company: '새 회사', role: '새 직함' });
    };
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);

    save(dialog);
    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
    save(dialog);
    fireEvent.submit(dialog.querySelector('form')!);

    expect(isDisabled(within(dialog).getByRole('button', { name: '저장' }))).toBe(true);
    // fetch는 비동기로 불리므로 한 틱 더 기다린 뒤에도 1개인지 본다(막지 않았다면 이때 두 번째가 나간다).
    await sleep(30);
    expect(createCalls(http)).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('생성 성공 뒤 목록 GET이 늦어도 새 줄이 맨 아래에 보인다 (규약 15)', async () => {
    await openManager(client);
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    const dialog = await openCreate();
    fillCreate(dialog, { company: '새 회사', role: '새 직함' });

    save(dialog);
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));

    await waitFor(() => expect(rowNames().at(-1)).toBe('새 회사 새 직함'));
    gate.release();
  });

  it('Enter로 제출해도 한 번만 보낸다(회사 입력에서)', async () => {
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);

    fireEvent.submit(dialog.querySelector('form')!);

    await waitFor(() => expect(createCalls(http)).toHaveLength(1));
  });
});

describe('생성 실패 (규약 13)', () => {
  it('400: 창 안 role="alert"로 "입력한 내용을 확인해 주세요."를 보이고 입력을 유지한다', async () => {
    fake.onCreate = () => errorResponse(400, 'VALIDATION_FAILED');
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '유지될 회사' });

    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.badRequest);
    expect(companyField(dialog)).toHaveValue('유지될 회사');
    expect(isDisabled(within(dialog).getByRole('button', { name: '저장' }))).toBe(false);
  });

  it('500: 창 안 role="alert"로 "저장하지 못했습니다…"를 보이고 입력을 유지한다', async () => {
    fake.onCreate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog, { company: '유지될 회사' });

    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
    expect(companyField(dialog)).toHaveValue('유지될 회사');
  });

  it('실패 뒤 고쳐서 다시 저장할 수 있다', async () => {
    fake.onCreate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);
    save(dialog);
    await within(dialog).findByRole('alert');
    fake.onCreate = undefined;

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createCalls(http)).toHaveLength(2);
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onCreate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);
    const dialog = await openCreate();
    fillCreate(dialog);

    save(dialog);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(screen.queryByText(TEXT.saveFailed)).toBeNull();
  });
});

describe('편집 창 (규약 7·12)', () => {
  const alpha = (): Experience => seed()[0]!;

  it('"경력 편집" 창이 지금 값으로 채워 열린다', async () => {
    await openManager(client);

    const dialog = await openEdit('Beta Works Developer');

    expect(companyField(dialog)).toHaveValue('Beta Works');
    expect(roleField(dialog)).toHaveValue('Developer');
    expect(logoField(dialog)).toHaveValue('');
    expect(startedField(dialog)).toHaveValue('2021-09-01');
    expect(endedField(dialog)).toHaveValue('2023-02-28');
    expect(descriptionField(dialog)).toHaveValue('Beta Works Developer 설명');
  });

  it('회사만 바꾸면 회사만 보낸다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(companyField(dialog), 'Beta Works 2');

    save(dialog);

    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    expect(updateCalls(http)[0]!.path).toBe('/api/admin/experiences/2');
    expect(hasCsrfHeader(updateCalls(http)[0]!)).toBe(true);
    expect(patchBody()).toEqual({ company: 'Beta Works 2' });
  });

  it('직함·설명·시작일만 바꾸면 그것만 보낸다(종료일은 그대로면 없다)', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');
    typeInto(descriptionField(dialog), '새 설명');
    typeInto(startedField(dialog), '2021-10-01');

    save(dialog);

    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    expect(patchBody()).toEqual({ role: 'Lead', description: '새 설명', startedOn: '2021-10-01' });
    expect(patchBody()).not.toHaveProperty('endedOn');
  });

  it('종료일이 있던 경력에서 "현재 진행 중"을 켜면 endedOn: null만 보낸다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    fireEvent.click(currentBox(dialog));

    save(dialog);

    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    expect(patchBody()).toEqual({ endedOn: null });
  });

  it('진행 중이던 경력에서 끄고 종료일을 넣으면 endedOn만 보낸다', async () => {
    await openManager(client);
    const dialog = await openEdit('Alpha Labs Backend Developer');
    fireEvent.click(currentBox(dialog));
    typeInto(endedField(dialog), '2024-12-31');

    save(dialog);

    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    expect(patchBody()).toEqual({ endedOn: '2024-12-31' });
  });

  it('진행 중이던 경력은 끄고 종료일을 비운 채로는 저장할 수 없다', async () => {
    await openManager(client);
    const dialog = await openEdit('Alpha Labs Backend Developer');
    fireEvent.click(currentBox(dialog));

    save(dialog);

    expect(updateCalls(http)).toHaveLength(0);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnRequired]);
  });

  it('로고를 지우면 logoUrl: null만 보낸다', async () => {
    await openManager(client);
    const dialog = await openEdit('Alpha Labs Backend Developer');
    expect(logoField(dialog)).toHaveValue(LOGO_URL);

    fireEvent.click(within(dialog).getByRole('button', { name: '로고 지우기' }));
    save(dialog);

    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    expect(patchBody()).toEqual({ logoUrl: null });
  });

  it('로고를 직접 입력하면 logoUrl만 보낸다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(logoField(dialog), 'https://example.com/logo.png');

    save(dialog);

    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    expect(patchBody()).toEqual({ logoUrl: 'https://example.com/logo.png' });
  });

  it('바뀐 것이 없으면 요청 없이 닫는다', async () => {
    await openManager(client);
    const dialog = await openEdit('Alpha Labs Backend Developer');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls(http)).toHaveLength(0);
  });

  it('앞뒤 공백만 바뀐 것은 바뀐 것으로 치지 않는다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(companyField(dialog), '  Beta Works  ');
    typeInto(descriptionField(dialog), ' Beta Works Developer 설명\n');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateCalls(http)).toHaveLength(0);
  });

  it('저장된 종료일보다 늦은 시작일로 바꾸면 합친 값으로 검사해 요청하지 않는다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(startedField(dialog), '2024-01-01');

    save(dialog);

    expect(updateCalls(http)).toHaveLength(0);
    expect(errorTextsOf(endedField(dialog))).toEqual([TEXT.endedOnBefore]);
  });

  it('200: 닫히고 "경력을 저장했습니다."를 보이며 표가 바뀐다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(politeText()).toContain(TEXT.saved);
    expect(rowNames()).toContain('Beta Works Lead');
  });

  it('저장 성공 뒤 목록 GET이 늦어도 표가 새 값이고, 창을 다시 열면 새 값으로 채워진다 (규약 15)', async () => {
    await openManager(client);
    const gate = deferred();
    fake.onList = async () => {
      await gate.gate;
      return jsonResponse(200, fake.items);
    };
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));

    await waitFor(() => expect(rowNames()).toContain('Beta Works Lead'));
    expect(rowNames()).not.toContain('Beta Works Developer');
    const again = await openEdit('Beta Works Lead');
    expect(roleField(again)).toHaveValue('Lead');
    gate.release();
  });

  it('요청 중에는 "저장"이 잠기고 중복 요청이 나가지 않는다', async () => {
    const gate = deferred();
    fake.onUpdate = async () => {
      await gate.gate;
      return jsonResponse(200, { ...alpha(), id: 2, role: 'Lead' });
    };
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);
    await waitFor(() => expect(updateCalls(http)).toHaveLength(1));
    save(dialog);
    fireEvent.submit(dialog.querySelector('form')!);
    await sleep(30);

    expect(isDisabled(within(dialog).getByRole('button', { name: '저장' }))).toBe(true);
    expect(updateCalls(http)).toHaveLength(1);
    gate.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('400: 창 안 role="alert"로 "입력한 내용을 확인해 주세요."를 보이고 입력을 유지한다', async () => {
    fake.onUpdate = () => errorResponse(400, 'VALIDATION_FAILED');
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.badRequest);
    expect(roleField(dialog)).toHaveValue('Lead');
  });

  it('404: 창을 닫고 role="alert"로 "이미 삭제된 경력입니다."를 보이며 목록을 다시 불러온다', async () => {
    fake.onUpdate = () => errorResponse(404, 'EXPERIENCE_NOT_FOUND');
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent(TEXT.gone);
    await waitFor(() => expect(listCalls(http)).toHaveLength(2));
  });

  it('500: 창 안 role="alert"로 저장 실패를 알리고 입력을 유지한다', async () => {
    fake.onUpdate = () => errorResponse(500, 'INTERNAL_ERROR');
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(TEXT.saveFailed);
    expect(roleField(dialog)).toHaveValue('Lead');
  });

  it('401이면 안내하지 않는다', async () => {
    fake.onUpdate = () => errorResponse(401, 'UNAUTHORIZED');
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');

    save(dialog);

    await waitFor(() => expect(redirectedToLogin()).toBe(true));
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});

describe('표 위 안내 지우기 (규약 15)', () => {
  it('저장 성공 안내는 새 창을 여는 순간 지운다', async () => {
    await openManager(client);
    const dialog = await openEdit('Beta Works Developer');
    typeInto(roleField(dialog), 'Lead');
    save(dialog);
    await waitFor(() => expect(politeText()).toContain(TEXT.saved));

    fireEvent.click(button('새 경력'));

    await waitFor(() => expect(politeText()).not.toContain(TEXT.saved));
  });
});
