import { expect, type Locator, type Page } from '@playwright/test';

// 프로젝트 편집 화면의 "기술 추가" 여닫기·스위치를 다루는 공통 도구 (M4-U7 규약 8·11).
// 단위 시험은 test/admin/projects-harness.tsx의 같은 이름 도구(openTechPicker·pickTech)를 쓴다.
// 풀스택 E2E도 이 도구로 기술을 고른다(체크박스는 접힌 동안 화면에 없다).

export const techGroup = (page: Page): Locator => page.getByRole('group', { name: '기술스택' });

export const techToggle = (page: Page): Locator =>
  techGroup(page).getByRole('button', { name: '기술 추가', exact: true });

/** 접혀 있는 "기술 추가"를 편다(처음에는 접혀 있다). 이미 펴져 있으면 그대로 둔다. */
export async function openTechPicker(page: Page) {
  if ((await techToggle(page).getAttribute('aria-expanded')) !== 'true') {
    await techToggle(page).click();
  }
  await expect(techToggle(page)).toHaveAttribute('aria-expanded', 'true');
}

/** 펼친 목록에서 기술 하나를 골라 켠다(접혀 있으면 먼저 편다). 이미 켜져 있으면 그대로다. */
export async function pickTech(page: Page, name: string) {
  await openTechPicker(page);
  const box = page.getByRole('checkbox', { name, exact: true });
  if (!(await box.isChecked())) await box.check();
  await expect(box).toBeChecked();
}

/** 스위치 "공개"·"Featured". 체크박스가 아니라 role=switch다. */
export const switchOf = (page: Page, name: '공개' | 'Featured'): Locator =>
  page.getByRole('switch', { name, exact: true });

/** 스위치를 원하는 값으로 맞춘다(이미 같으면 누르지 않는다). */
export async function setSwitch(page: Page, name: '공개' | 'Featured', on: boolean) {
  const target = switchOf(page, name);
  if ((await target.getAttribute('aria-checked')) !== String(on)) await target.click();
  await expect(target).toHaveAttribute('aria-checked', String(on));
}
