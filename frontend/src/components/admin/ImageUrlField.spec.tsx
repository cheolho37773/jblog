import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installFakeBroadcastChannel,
  installHttpMock,
  mockLocation,
  polyfillDialog,
  type LocationMock,
} from '../../../test/admin/browser-mocks';
import { FakeMediaApi, mediaItem } from '../../../test/admin/post-editor-harness';

/**
 * M4-09 ① 선작성: 공용 이미지 주소 칸 ImageUrlField (지시서 동작 규약 8·16, 테스트 대상 인터페이스).
 * 프로필의 AvatarField에서 뽑았다: group(legend) 안에 입력(label)·"이미지 선택"·지우기(clearLabel)·미리보기(previewAlt)·빈 값 안내(emptyText).
 * 미리보기는 displayableMediaUrl을 통과한 값일 때만 그리고 previewClassName을 이미지에 붙인다. 오류는 입력의 aria-describedby로 잇는다.
 */

const http = installHttpMock();

type Props = {
  id: string;
  legend: string;
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  previewAlt: string;
  previewClassName: string;
  emptyText: string;
  clearLabel: string;
};

async function loadField(): Promise<ComponentType<Props>> {
  const path = './ImageUrlField';
  return ((await import(/* @vite-ignore */ path)) as { ImageUrlField: ComponentType<Props> })
    .ImageUrlField;
}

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
  media = new FakeMediaApi();
  http.respondWith((call) => media.handle(call));
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  location.restore();
  client.clear();
});

async function draw(props: Partial<Props> = {}) {
  const ImageUrlField = await loadField();
  const onChange = vi.fn();
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <ImageUrlField
          id="logo"
          legend="로고"
          label="로고 URL"
          value=""
          onChange={onChange}
          previewAlt="로고 미리보기"
          previewClassName="size-12 object-contain"
          emptyText="비어 있습니다"
          clearLabel="로고 지우기"
          {...props}
        />
      </QueryClientProvider>,
    );
  });
  return onChange;
}

describe('구조', () => {
  it('group(legend) 안에 입력·"이미지 선택"·지우기 버튼이 있고 입력 id는 id다', async () => {
    await draw({ id: 'logo-field' });

    const group = screen.getByRole('group', { name: '로고' });
    const input = within(group).getByRole('textbox', { name: '로고 URL' });
    expect(input).toHaveAttribute('id', 'logo-field');
    expect(within(group).getByRole('button', { name: '이미지 선택' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: '로고 지우기' })).toBeInTheDocument();
  });

  it('입력하면 onChange에 값을 넘긴다', async () => {
    const onChange = await draw();

    fireEvent.change(screen.getByRole('textbox', { name: '로고 URL' }), {
      target: { value: 'https://example.com/a.png' },
    });

    expect(onChange).toHaveBeenCalledWith('https://example.com/a.png');
  });

  it('오류는 입력의 aria-invalid·aria-describedby로 이어진다', async () => {
    await draw({ error: '주소 오류' });

    const input = screen.getByRole('textbox', { name: '로고 URL' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('주소 오류');
  });
});

describe('빈 값·미리보기', () => {
  it('값이 비면 emptyText를 보이고 미리보기가 없고 지우기는 잠겨 있다', async () => {
    await draw({ value: '' });

    expect(screen.getByText('비어 있습니다')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '로고 미리보기' })).toBeNull();
    expect(screen.getByRole('button', { name: '로고 지우기' })).toBeDisabled();
  });

  it('값이 있으면 previewAlt 이름의 이미지에 previewClassName을 붙이고 emptyText는 없다', async () => {
    await draw({ value: 'https://example.com/a.png' });

    const image = screen.getByRole('img', { name: '로고 미리보기' });
    expect(image).toHaveAttribute('src', 'https://example.com/a.png');
    expect(image.className).toContain('size-12');
    expect(image.className).toContain('object-contain');
    expect(screen.queryByText('비어 있습니다')).toBeNull();
    expect(screen.getByRole('button', { name: '로고 지우기' })).toBeEnabled();
  });

  it('/uploads/ 경로도 그리고 앞뒤 공백은 뺀 주소로 그린다', async () => {
    await draw({ value: '  /uploads/2026/12/a.png ' });

    expect(screen.getByRole('img', { name: '로고 미리보기' })).toHaveAttribute(
      'src',
      '/uploads/2026/12/a.png',
    );
  });

  it.each([
    'h',
    'ftp://example.com/a.png',
    'javascript:alert(1)',
    `https://example.com/${'a'.repeat(481)}`,
  ])('규약 10을 통과하지 못한 값 %j으로는 이미지를 그리지 않는다', async (value) => {
    await draw({ value });

    expect(screen.queryByRole('img', { name: '로고 미리보기' })).toBeNull();
  });

  it('지우기는 onChange("")를 부른다', async () => {
    const onChange = await draw({ value: 'https://example.com/a.png' });

    fireEvent.click(screen.getByRole('button', { name: '로고 지우기' }));

    expect(onChange).toHaveBeenCalledWith('');
  });
});

describe('이미지 선택', () => {
  it('"이미지 선택"은 선택 창을 열고, 고르면 onChange(url) 뒤 창이 닫힌다', async () => {
    const item = mediaItem({ originalName: 'pick-me.png' });
    media.items = [item];
    const onChange = await draw();

    fireEvent.click(screen.getByRole('button', { name: '이미지 선택' }));
    const dialog = await screen.findByRole('dialog', { name: '이미지 선택' });
    fireEvent.click(within(dialog).getByRole('tab', { name: '업로드한 이미지' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'pick-me.png' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onChange).toHaveBeenCalledWith(item.url);
  });

  it('고르지 않고 "닫기"를 누르면 onChange는 부르지 않는다', async () => {
    const onChange = await draw();
    fireEvent.click(screen.getByRole('button', { name: '이미지 선택' }));
    const dialog = await screen.findByRole('dialog', { name: '이미지 선택' });

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });
});
