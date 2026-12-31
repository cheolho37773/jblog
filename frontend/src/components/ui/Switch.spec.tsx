import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';

/**
 * M4-05b ① 선작성: 공용 스위치 Switch (지시서 규약 9, "테스트 대상 인터페이스").
 * `<button type="button" role="switch" aria-checked aria-label>`. 메뉴·카테고리 화면의 스위치와 모양이 같다:
 * 트랙 h-7 w-12, 켜짐 bg-primary-strong / 꺼짐 bg-switch-off(M4-U9a 규약 1), 손잡이 translate-x-5(켜짐), 터치 영역 after:-inset-2.
 * 없는 모듈을 정적으로 import하면 타입 검사가 멈추므로 동적으로 불러온다.
 */

interface SwitchProps {
  checked: boolean;
  label: string;
  disabled?: boolean;
  describedBy?: string;
  onToggle: () => void;
}

async function loadSwitch(): Promise<ComponentType<SwitchProps>> {
  const path = './Switch';
  const loaded = (await import(/* @vite-ignore */ path)) as { Switch?: ComponentType<SwitchProps> };
  if (!loaded.Switch) throw new Error('공용 Switch(frontend/src/components/ui/Switch.tsx)가 없다');
  return loaded.Switch;
}

async function renderSwitch(props: Partial<SwitchProps> = {}) {
  const Switch = await loadSwitch();
  const onToggle = props.onToggle ?? vi.fn();
  render(
    <Switch checked={false} label="Blog 표시" disabled={false} {...props} onToggle={onToggle} />,
  );
  return { onToggle, button: screen.getByRole('switch') };
}

describe('Switch', () => {
  it('type="button"인 button 요소이고 role="switch"이며 이름은 label이다', async () => {
    const { button } = await renderSwitch({ label: '프로필 소개 표시' });

    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');
    expect(screen.getByRole('switch', { name: '프로필 소개 표시' })).toBe(button);
  });

  it.each([true, false])('checked=%s이면 aria-checked도 같다', async (checked) => {
    const { button } = await renderSwitch({ checked });

    expect(button).toHaveAttribute('aria-checked', String(checked));
  });

  it('켜짐은 bg-primary-strong이고 꺼짐 색(bg-switch-off)·옛 색(bg-toggle-track)이 섞이지 않는다', async () => {
    const on = await renderSwitch({ checked: true });
    expect(on.button.className).toContain('bg-primary-strong');
    expect(on.button.className).not.toContain('bg-toggle-track');
    expect(on.button.className).not.toContain('bg-switch-off');
  });

  it('꺼짐 트랙은 bg-switch-off이고 옛 bg-toggle-track은 쓰지 않는다', async () => {
    const { button } = await renderSwitch({ checked: false });

    expect(button.className).toContain('bg-switch-off');
    expect(button.className).not.toContain('bg-toggle-track');
    expect(button.className).not.toContain('bg-primary-strong');
  });

  it('메뉴 스위치와 같은 크기(h-7 w-12)·터치 영역(after:-inset-2)·둥근 모양을 쓴다', async () => {
    const { button } = await renderSwitch();

    for (const token of ['h-7', 'w-12', 'rounded-full', 'after:-inset-2', 'shrink-0']) {
      expect(button.className).toContain(token);
    }
  });

  it('손잡이는 장식(aria-hidden)이고 켜졌을 때만 translate-x-5로 옮겨진다', async () => {
    const off = await renderSwitch({ checked: false });
    const offKnob = off.button.querySelector('span[aria-hidden="true"]');
    expect(offKnob).not.toBeNull();
    expect(offKnob!.className).not.toContain('translate-x-5');
    expect(offKnob!.className).toContain('bg-toggle-knob');
  });

  it('켜진 손잡이는 translate-x-5다', async () => {
    const { button } = await renderSwitch({ checked: true });

    expect(button.querySelector('span[aria-hidden="true"]')!.className).toContain('translate-x-5');
  });

  it('describedBy를 주면 aria-describedby로 이어지고, 없으면 속성이 없다', async () => {
    const withHelp = await renderSwitch({ describedBy: 'help-id' });
    expect(withHelp.button).toHaveAttribute('aria-describedby', 'help-id');
  });

  it('describedBy가 없으면 aria-describedby 속성을 달지 않는다', async () => {
    const { button } = await renderSwitch();

    expect(button).not.toHaveAttribute('aria-describedby');
  });

  it('누르면 onToggle을 한 번 부른다', async () => {
    const { button, onToggle } = await renderSwitch();

    await userEvent.click(button);

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('키보드로 조작한다: 포커스 후 Enter·Space 각각 onToggle을 부른다', async () => {
    const { button, onToggle } = await renderSwitch();
    const user = userEvent.setup();

    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('disabled이면 누를 수 없고 onToggle이 불리지 않는다', async () => {
    const { button, onToggle } = await renderSwitch({ disabled: true });

    await userEvent.click(button);

    expect(button).toBeDisabled();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('disabled가 아니면 누를 수 있다', async () => {
    const { button } = await renderSwitch({ disabled: false });

    expect(button).toBeEnabled();
  });
});
