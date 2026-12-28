import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-09 ① 선작성: 공용 입력 묶음 FormField (지시서 동작 규약 16, 테스트 대상 인터페이스).
 * 프로필의 ProfileField를 옮긴 것이고 `type?: 'text' | 'date'`가 더해진다. 기존 동작(라벨·오류·도움말·aria-describedby·textarea·hideLabel)은 그대로다.
 * 프로필 화면 쪽 사용은 ProfileManager 테스트가 이미 본다. 여기서는 새 파일의 계약과 date만 본다.
 */

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'date';
  error?: string;
  help?: string;
  disabled?: boolean;
  rows?: number;
  hideLabel?: boolean;
  describedBy?: string;
  prefix?: string;
};

async function loadField(): Promise<ComponentType<Props>> {
  const path = './FormField';
  return ((await import(/* @vite-ignore */ path)) as { FormField: ComponentType<Props> }).FormField;
}

async function draw(props: Partial<Props> = {}) {
  const FormField = await loadField();
  const onChange = vi.fn();
  render(<FormField id="f" label="이름" value="" onChange={onChange} {...props} />);
  return onChange;
}

describe('text(기본)', () => {
  it('라벨로 찾는 type="text" 입력이고 입력하면 onChange에 값을 넘긴다', async () => {
    const onChange = await draw({ value: '값' });

    const input = screen.getByRole('textbox', { name: '이름' });
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('값');
    fireEvent.change(input, { target: { value: '바뀜' } });
    expect(onChange).toHaveBeenCalledWith('바뀜');
  });

  it('id가 입력의 id다', async () => {
    await draw({ id: 'company' });

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveAttribute('id', 'company');
  });

  it('오류가 있으면 aria-invalid와 aria-describedby로 오류 문구와 잇는다', async () => {
    await draw({ error: '틀렸습니다' });

    const input = screen.getByRole('textbox', { name: '이름' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('틀렸습니다')).toBeInTheDocument();
    expect(input).toHaveAccessibleDescription('틀렸습니다');
  });

  it('도움말과 오류가 함께 있으면 둘 다 설명에 이어진다', async () => {
    await draw({ help: '도움말', error: '틀렸습니다' });

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveAccessibleDescription(
      /도움말.*틀렸습니다|틀렸습니다.*도움말/,
    );
  });

  it('오류가 없으면 aria-invalid가 없다', async () => {
    await draw({ help: '도움말' });

    const input = screen.getByRole('textbox', { name: '이름' });
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAccessibleDescription('도움말');
  });

  it('rows를 주면 textarea로 그린다', async () => {
    await draw({ rows: 4 });

    expect(screen.getByRole('textbox', { name: '이름' }).tagName).toBe('TEXTAREA');
  });

  it('disabled를 입력에 전한다', async () => {
    await draw({ disabled: true });

    expect(screen.getByRole('textbox', { name: '이름' })).toBeDisabled();
  });

  it('hideLabel이면 라벨이 화면에서 숨겨지고 이름은 남는다', async () => {
    await draw({ hideLabel: true });

    expect(screen.getByText('이름').className).toMatch(/sr-only/);
    expect(screen.getByRole('textbox', { name: '이름' })).toBeInTheDocument();
  });

  it('describedBy로 준 바깥 요소 id도 설명에 잇는다', async () => {
    const FormField = await loadField();
    render(
      <>
        <p id="outside">바깥 설명</p>
        <FormField id="f" label="이름" value="" onChange={() => {}} describedBy="outside" />
      </>,
    );

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveAccessibleDescription('바깥 설명');
  });
});

// M4-10b ③: 주소 입력 앞의 "/projects/"에 쓰려고 더한 선택 속성.
describe('prefix', () => {
  it('주지 않으면 묶음은 라벨·입력·오류·도움말뿐이다(감싸는 요소가 없다)', async () => {
    await draw({ help: '도움말', error: '틀렸습니다' });

    const group = screen.getByRole('textbox', { name: '이름' }).parentElement!;
    expect([...group.children].map((child) => child.tagName)).toEqual(['LABEL', 'INPUT', 'P', 'P']);
  });

  it('주면 입력 앞에 보이되 값·이름·설명에는 들어가지 않는다', async () => {
    const onChange = await draw({
      prefix: '/projects/',
      value: 'my',
      help: '도움말',
      error: '틀림',
    });

    const input = screen.getByRole('textbox', { name: '이름' });
    const prefix = screen.getByText('/projects/');
    expect(prefix.nextElementSibling).toBe(input);
    expect(prefix).toHaveAttribute('aria-hidden', 'true');
    expect(input).toHaveValue('my');
    expect(input).toHaveAttribute('id', 'f');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')!.split(' ')).toHaveLength(2);
    expect(input).not.toHaveAccessibleDescription(/projects/);
    fireEvent.change(input, { target: { value: 'next' } });
    expect(onChange).toHaveBeenCalledWith('next');
  });
});

describe("type='date'", () => {
  it('type="date" 입력을 그리고 라벨로 찾는다', async () => {
    await draw({ type: 'date', label: '시작일', value: '2024-01-31' });

    const input = screen.getByLabelText('시작일');
    expect(input).toHaveAttribute('type', 'date');
    expect(input).toHaveValue('2024-01-31');
  });

  it('값을 바꾸면 onChange에 YYYY-MM-DD 문자열을 넘긴다', async () => {
    const onChange = await draw({ type: 'date', label: '시작일' });

    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2024-02-29' } });

    expect(onChange).toHaveBeenCalledWith('2024-02-29');
  });

  it('오류·도움말·disabled가 text와 똑같이 동작한다', async () => {
    await draw({
      type: 'date',
      label: '종료일',
      help: '연.월만 보입니다.',
      error: '종료일 오류',
      disabled: true,
    });

    const input = screen.getByLabelText('종료일');
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(
      /연\.월만 보입니다\..*종료일 오류|종료일 오류.*연\.월만 보입니다\./,
    );
  });
});
