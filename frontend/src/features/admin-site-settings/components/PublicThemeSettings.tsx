'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import {
  fetchAdminSiteSettings,
  SITE_SETTINGS_QUERY_KEY,
  SiteSettingsApiError,
  updatePublicTheme,
  type PublicTheme,
  type SiteSettings,
} from '../lib/site-settings-api';

const GROUP_LABEL = '공개 화면 테마';

const OPTIONS: ReadonlyArray<{
  value: PublicTheme;
  label: string;
  changed: string;
  help?: string;
}> = [
  { value: 'LIGHT', label: '라이트', changed: '라이트로' },
  { value: 'DARK', label: '다크', changed: '다크로' },
  {
    value: 'SYSTEM',
    label: '기기 설정',
    changed: '기기 설정으로',
    help: '방문자 기기의 라이트·다크 설정을 따릅니다.',
  },
];

const MESSAGES = {
  description: '공개 사이트에만 적용됩니다. 관리자 화면의 테마는 오른쪽 위 버튼으로 따로 바꿉니다.',
  loading: '공개 화면 테마를 불러오고 있습니다…',
  loadFailed: '공개 화면 테마를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '공개 화면 테마를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changed: (changed: string) => `공개 화면 테마를 ${changed} 바꿨습니다.`,
} as const;

// 기능끼리 import하지 않으므로(개요 D26) 응답 값 보정은 여기서 한다. 세 값 밖이면 기기 설정으로 본다.
function toKnownTheme(value: unknown): PublicTheme {
  return OPTIONS.find((option) => option.value === value)?.value ?? 'SYSTEM';
}

type Notice = { kind: 'status' | 'alert'; text: string };

function Notices({ notice }: { notice: Notice | null }) {
  return (
    <>
      {/* 안내 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다. */}
      <p aria-live="polite" className="text-b5 text-muted empty:hidden">
        {notice?.kind === 'status' ? notice.text : ''}
      </p>
      {notice?.kind === 'alert' && (
        <p role="alert" className="text-b5 text-danger">
          {notice.text}
        </p>
      )}
    </>
  );
}

function ThemeOption({
  option,
  checked,
  disabled,
  onSelect,
}: {
  option: (typeof OPTIONS)[number];
  checked: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const helpId = useId();
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-b4 text-body flex items-center gap-2">
        <input
          type="radio"
          name="public-theme"
          value={option.value}
          checked={checked}
          disabled={disabled}
          aria-describedby={option.help ? helpId : undefined}
          onChange={onSelect}
          className="accent-primary size-4 disabled:cursor-not-allowed"
        />
        {option.label}
      </label>
      {option.help && (
        <span id={helpId} className="text-b5 text-muted pl-6">
          {option.help}
        </span>
      )}
    </div>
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

  // 진행 중인 조회를 먼저 취소한다. 늦게 도착한 옛 응답이 방금 반영한 값을 되돌리면 안 된다.
  async function applyResponse(updated: SiteSettings) {
    await queryClient.cancelQueries({ queryKey: SITE_SETTINGS_QUERY_KEY });
    queryClient.setQueryData<SiteSettings>(SITE_SETTINGS_QUERY_KEY, updated);
  }

  async function select(option: (typeof OPTIONS)[number]) {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    setNotice(null);
    try {
      const updated = await updatePublicTheme(option.value);
      await applyResponse(updated);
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
    <section className="flex max-w-2xl flex-col gap-4">
      <h2 className="text-h4 text-strong">{GROUP_LABEL}</h2>
      <p id={descriptionId} className="text-b4 text-muted">
        {MESSAGES.description}
      </p>
      <Notices notice={notice} />
      <Body
        settings={settings}
        descriptionId={descriptionId}
        disabled={isSaving}
        onSelect={select}
      />
    </section>
  );
}

function Body({
  settings,
  descriptionId,
  disabled,
  onSelect,
}: {
  settings: ReturnType<typeof useQuery<SiteSettings>>;
  descriptionId: string;
  disabled: boolean;
  onSelect: (option: (typeof OPTIONS)[number]) => void;
}) {
  if (settings.isPending) {
    return (
      <p aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (settings.isError) {
    if (settings.error instanceof SiteSettingsApiError && settings.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  const current = toKnownTheme(settings.data.publicTheme);
  return (
    <div
      role="radiogroup"
      aria-label={GROUP_LABEL}
      aria-describedby={descriptionId}
      className="flex flex-col gap-3"
    >
      {OPTIONS.map((option) => (
        <ThemeOption
          key={option.value}
          option={option}
          checked={option.value === current}
          disabled={disabled}
          onSelect={() => onSelect(option)}
        />
      ))}
    </div>
  );
}
