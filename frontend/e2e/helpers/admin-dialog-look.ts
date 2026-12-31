import { expect, type Locator } from '@playwright/test';
import { color, CONTROL_SIZE, status } from './admin-table-layout';
import type { Theme } from './theme';

// M4-U9b 규약 1·3·4: 관리자 대화상자의 버튼·입력칸 모양(UI §5.10)을 계산값으로 확인한다.
// 구현 클래스 이름이 아니라 화면에 그려진 색·크기·모서리만 본다.

export type ButtonKind = 'primary' | 'secondary' | 'text' | 'icon';

const RADIUS = '8px';
const INPUT_MIN_HEIGHT = 46;
const TOLERANCE = 0.5;
const TRANSPARENT = 'rgba(0, 0, 0, 0)';

/** 창 안의 글자·날짜·선택 칸. 체크박스·라디오·파일 칸은 입력칸 규칙이 아니다. */
export const FIELD_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]), select, textarea';

interface LookStyle {
  height: number;
  width: number;
  radius: string;
  background: string;
  textColor: string;
  borderWidth: string;
  borderColor: string;
  pill: boolean;
}

async function lookOf(target: Locator): Promise<LookStyle> {
  return target.evaluate((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return {
      height: box.height,
      width: box.width,
      radius: style.borderTopLeftRadius,
      background: style.backgroundColor,
      textColor: style.color,
      borderWidth: style.borderTopWidth,
      borderColor: style.borderTopColor,
      pill: parseFloat(style.borderTopLeftRadius) > box.height / 2 - 1,
    };
  });
}

/** 규약 1: 높이 44 이상·radius 8, 종류별 색(primary 채움 / secondary 흰 바탕+1px border-strong / text 테두리·배경 없음). */
export async function expectButtonLook(
  button: Locator,
  kind: ButtonKind,
  { theme, label }: { theme: Theme; label: string },
) {
  const look = await lookOf(button);
  expect(look.height, `${label}: 높이 44 이상`).toBeGreaterThanOrEqual(CONTROL_SIZE - TOLERANCE);
  expect(look.radius, `${label}: radius 8`).toBe(RADIUS);
  expect(look.pill, `${label}: 알약(pill) 모양이 아니다`).toBe(false);
  if (kind === 'primary') {
    expect(look.background, `${label}: primary 바탕`).toBe(color('primaryStrong', theme));
    expect(look.background, `${label}: 위험색으로 바꾸지 않는다(규약 2)`).not.toBe(
      status('danger', theme).background,
    );
  }
  if (kind === 'secondary') {
    expect(look.background, `${label}: secondary 흰 바탕`).toBe(color('surface', theme));
    expect(look.borderWidth, `${label}: secondary 테두리 1px`).toBe('1px');
    expect(look.borderColor, `${label}: border-strong`).toBe(color('borderStrong', theme));
  }
  if (kind === 'text') {
    expect(look.background, `${label}: 글자 버튼은 배경이 없다`).toBe(TRANSPARENT);
    expect(look.borderWidth, `${label}: 글자 버튼은 테두리가 없다`).toBe('0px');
  }
  if (kind === 'icon') {
    expect(Math.abs(look.width - CONTROL_SIZE), `${label}: 폭 44`).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(look.height - CONTROL_SIZE), `${label}: 높이 44`).toBeLessThanOrEqual(
      TOLERANCE,
    );
  }
}

/** 규약 3: 흰 배경(surface)·1px border-strong·높이 46 이상·radius 8. */
export async function expectInputLook(field: Locator, theme: Theme, label: string) {
  const look = await lookOf(field);
  expect(look.background, `${label}: 흰 배경(surface)`).toBe(color('surface', theme));
  expect(look.borderWidth, `${label}: 테두리 1px`).toBe('1px');
  expect(look.borderColor, `${label}: border-strong`).toBe(color('borderStrong', theme));
  expect(look.height, `${label}: 높이 46 이상`).toBeGreaterThanOrEqual(
    INPUT_MIN_HEIGHT - TOLERANCE,
  );
  expect(look.radius, `${label}: radius 8`).toBe(RADIUS);
}

export interface DialogLookSpec {
  /** 버튼 이름 → 종류. 이름은 exact로 찾는다. */
  buttons: Record<string, ButtonKind>;
  /** 창 안의 입력칸(글자·날짜·선택)이 하나 이상 있어야 하는가. */
  expectsFields?: boolean;
}

/** 창 안의 이름 붙은 버튼과 모든 입력칸의 모양을 확인한다. */
export async function expectDialogLook(dialog: Locator, theme: Theme, spec: DialogLookSpec) {
  for (const [name, kind] of Object.entries(spec.buttons)) {
    const button = dialog.getByRole('button', { name, exact: true });
    await expect(button, `버튼 "${name}"`).toHaveCount(1);
    await expectButtonLook(button, kind, { theme, label: `버튼 "${name}"` });
  }
  const fields = dialog.locator(FIELD_SELECTOR);
  const count = await fields.count();
  if (spec.expectsFields) expect(count, '창 안에 입력칸이 있다').toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await expectInputLook(fields.nth(index), theme, `입력칸 ${index + 1}`);
  }
}
