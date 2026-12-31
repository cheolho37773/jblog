'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type ChangeEvent } from 'react';
import { Notices, type Notice } from '@/components/admin/Notices';
import { useRefocusAfterPending } from '@/components/admin/use-refocus-after-pending';
import { AdminCard } from '@/components/admin/ui/AdminCard';
import { ThemeThumbnail } from './ThemeThumbnail';
import { mergeChangedField } from '../lib/site-settings-cache';
import {
  fetchAdminSiteSettings,
  SITE_SETTINGS_QUERY_KEY,
  SiteSettingsApiError,
  updatePublicTheme,
  type PublicTheme,
  type SiteSettings,
} from '../lib/site-settings-api';

const GROUP_LABEL = '공개 화면 테마';

const OPTIONS: ReadonlyArray<{ value: PublicTheme; label: string; changed: string }> = [
  { value: 'LIGHT', label: '라이트', changed: '라이트로' },
  { value: 'DARK', label: '다크', changed: '다크로' },
  { value: 'SYSTEM', label: '기기 설정', changed: '기기 설정으로' },
];

const SYSTEM_VALUE: PublicTheme = 'SYSTEM';

const RADIO_GROUP_SELECTOR = '[role="radiogroup"]';

/** 요청이 끝난 뒤 선택된 라디오. 성공하면 새 값, 실패하면 원래 값이다. 기억해 둔 것은 라디오 묶음이다. */
const selectedRadioOf = (group: HTMLElement): HTMLElement | null =>
  group.querySelector<HTMLElement>('input[type="radio"]:checked');

const MESSAGES = {
  description: '공개 사이트에만 적용됩니다. 관리자 화면의 테마는 오른쪽 위 버튼으로 따로 바꿉니다.',
  systemHelp: '기기 설정은 방문자 기기의 라이트·다크 설정을 따릅니다.',
  loading: '공개 화면 테마를 불러오고 있습니다…',
  loadFailed: '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '공개 화면 테마를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changed: (changed: string) => `공개 화면 테마를 ${changed} 바꿨습니다.`,
} as const;

// 기능끼리 import하지 않으므로(개요 D26) 응답 값 보정은 여기서 한다. 세 값 밖이면 기기 설정으로 본다.
function toKnownTheme(value: unknown): PublicTheme {
  return OPTIONS.find((option) => option.value === value)?.value ?? 'SYSTEM';
}

// 세 열(카드 안쪽 폭 420 이상)에서는 그림이 위, 한 열에서는 그림이 왼쪽에 온다. 기준은 화면이 아니라 카드 폭이다.
const BOX_BASE =
  'rounded-admin-control flex min-h-11 items-center gap-3 border p-3 @min-[420px]:flex-col @min-[420px]:items-stretch';
// 고른 상자는 1px 테두리에 안쪽 1px 링을 더해 2px로 보인다. 두께가 같아 안의 내용이 움직이지 않는다.
const BOX_SELECTED = 'border-primary-strong ring-primary-strong ring-1 ring-inset';
const BOX_IDLE = 'border-border-strong';
const BOX_ENABLED = 'cursor-pointer';
const BOX_DISABLED = 'cursor-not-allowed opacity-50';

function ThemeOption({
  option,
  checked,
  disabled,
  describedBy,
  onSelect,
}: {
  option: (typeof OPTIONS)[number];
  checked: boolean;
  disabled: boolean;
  describedBy?: string;
  onSelect: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  const state = checked ? BOX_SELECTED : BOX_IDLE;
  return (
    <label className={`${BOX_BASE} ${state} ${disabled ? BOX_DISABLED : BOX_ENABLED}`}>
      <ThemeThumbnail value={option.value} />
      <span className="text-b4 text-body flex items-center gap-2">
        <input
          type="radio"
          name="public-theme"
          value={option.value}
          checked={checked}
          disabled={disabled}
          aria-describedby={describedBy}
          onChange={onSelect}
          className="accent-primary size-4 disabled:cursor-not-allowed"
        />
        {option.label}
      </span>
    </label>
  );
}

/**
 * 메뉴 설정 화면의 "공개 화면 테마" 칸 (지시서 M4-T3 규약 8~11). 라이트·다크·기기 설정 중 하나를 고른다.
 * 확인창 없이 바로 요청하고, 응답을 받은 뒤에 선택을 바꾼다(낙관적 반영 없음). 안내는 다음 선택 때 지운다.
 * 메뉴 칸과 조회·안내를 따로 둬 한쪽이 실패해도 다른 쪽은 정상이다.
 */
export function PublicThemeSettings() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: SITE_SETTINGS_QUERY_KEY,
    queryFn: fetchAdminSiteSettings,
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // ref는 같은 틱의 중복 선택을 막고, state는 화면 잠금을 그린다.
  const savingRef = useRef(false);
  const descriptionId = useId();
  const systemHelpId = useId();

  // 방향키로 고르면 포커스가 새 라디오로 옮겨진 뒤 변경이 일어난다. 요청 중 잠겨 포커스가 사라지면 끝난 뒤 선택된 라디오로 돌린다.
  const { remember } = useRefocusAfterPending(isSaving, selectedRadioOf);

  async function select(option: (typeof OPTIONS)[number], event: ChangeEvent<HTMLInputElement>) {
    if (savingRef.current) return;
    const group = event.currentTarget.closest<HTMLElement>(RADIO_GROUP_SELECTOR);
    if (group) remember({ currentTarget: group });
    savingRef.current = true;
    setIsSaving(true);
    setNotice(null);
    try {
      const updated = await updatePublicTheme(option.value);
      await mergeChangedField(queryClient, 'publicTheme', updated);
      const applied = OPTIONS.find((item) => item.value === toKnownTheme(updated.publicTheme));
      setNotice({ kind: 'status', text: MESSAGES.changed((applied ?? option).changed) });
    } catch (error) {
      if (error instanceof SiteSettingsApiError && error.isSignedOut) return;
      setNotice({ kind: 'alert', text: MESSAGES.changeFailed });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <AdminCard className="flex flex-col gap-4">
      <h2 className="text-b4-medium text-strong">{GROUP_LABEL}</h2>
      <p id={descriptionId} className="text-b5 text-muted">
        {MESSAGES.description}
      </p>
      <Notices notice={notice} />
      <Body
        settings={settings}
        descriptionId={descriptionId}
        systemHelpId={systemHelpId}
        disabled={isSaving}
        onSelect={select}
      />
    </AdminCard>
  );
}

function Body({
  settings,
  descriptionId,
  systemHelpId,
  disabled,
  onSelect,
}: {
  settings: ReturnType<typeof useQuery<SiteSettings>>;
  descriptionId: string;
  systemHelpId: string;
  disabled: boolean;
  onSelect: (option: (typeof OPTIONS)[number], event: ChangeEvent<HTMLInputElement>) => void;
}) {
  if (settings.isPending) {
    return (
      <p aria-live="polite" className="text-b5 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (settings.isError) {
    if (settings.error instanceof SiteSettingsApiError && settings.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b5 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  const current = toKnownTheme(settings.data.publicTheme);
  return (
    <div className="@container flex flex-col gap-3">
      <div
        role="radiogroup"
        aria-label={GROUP_LABEL}
        aria-describedby={descriptionId}
        className="grid grid-cols-1 gap-3 @min-[420px]:grid-cols-3"
      >
        {OPTIONS.map((option) => (
          <ThemeOption
            key={option.value}
            option={option}
            checked={option.value === current}
            disabled={disabled}
            describedBy={option.value === SYSTEM_VALUE ? systemHelpId : undefined}
            onSelect={(event) => onSelect(option, event)}
          />
        ))}
      </div>
      {/* 도움말은 상자 안에 넣지 않는다: 라디오 이름에 섞이지 않고 상자 크기도 같게 유지된다. */}
      <p id={systemHelpId} className="text-b5 text-muted">
        {MESSAGES.systemHelp}
      </p>
    </div>
  );
}
