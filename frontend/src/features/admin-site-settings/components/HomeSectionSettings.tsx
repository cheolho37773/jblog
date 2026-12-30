'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, LayoutGrid, User, type LucideIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Switch } from '@/components/ui/Switch';
import {
  fetchAdminSiteSettings,
  SITE_SETTINGS_QUERY_KEY,
  SiteSettingsApiError,
  updateHomeSection,
  type HomeSectionKey,
  type SiteSettings,
} from '../lib/site-settings-api';
import { mergeChangedField } from '../lib/site-settings-cache';
import { Notices, type Notice } from '@/components/admin/Notices';
import { AdminCard } from '@/components/admin/ui/AdminCard';

const GROUP_LABEL = 'Home 포트폴리오 섹션';

const ROW_ICON_SIZE = 20;

const SECTIONS: ReadonlyArray<{
  key: HomeSectionKey;
  label: string;
  name: string;
  icon: LucideIcon;
}> = [
  { key: 'showHomeProfile', label: '프로필 소개', name: '프로필 소개 표시', icon: User },
  { key: 'showHomeTechStacks', label: '기술 로고', name: '기술 로고 표시', icon: Cpu },
  { key: 'showHomeProjects', label: '대표 프로젝트', name: '대표 프로젝트 표시', icon: LayoutGrid },
];

type Section = (typeof SECTIONS)[number];

const MESSAGES = {
  description:
    '켠 섹션만 Home에 나옵니다. 켜도 입력한 내용이 없으면 보이지 않습니다. About·Projects 페이지에는 영향이 없습니다.',
  loading: 'Home 섹션 설정을 불러오고 있습니다…',
  loadFailed: 'Home 섹션 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: 'Home 섹션 설정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

// 문구의 조사가 글자마다 다르므로 문장을 섹션별로 고정한다.
const SHOWN_TEXT: Record<HomeSectionKey, string> = {
  showHomeProfile: '프로필 소개를 Home에 표시합니다.',
  showHomeTechStacks: '기술 로고를 Home에 표시합니다.',
  showHomeProjects: '대표 프로젝트를 Home에 표시합니다.',
};
const HIDDEN_TEXT: Record<HomeSectionKey, string> = {
  showHomeProfile: '프로필 소개를 Home에서 숨겼습니다.',
  showHomeTechStacks: '기술 로고를 Home에서 숨겼습니다.',
  showHomeProjects: '대표 프로젝트를 Home에서 숨겼습니다.',
};

/** 필드가 없거나 true가 아니면 꺼짐으로 본다(백엔드 규약: 설정이 없으면 false). */
function isShown(settings: SiteSettings, key: HomeSectionKey): boolean {
  return settings[key] === true;
}

/**
 * 메뉴 설정 화면의 "Home 포트폴리오 섹션" 칸 (지시서 M4-05b). 섹션별 스위치 3개.
 * 확인창 없이 바로 요청하고(그 필드 하나만), 응답을 받은 뒤에 스위치를 바꾼다(낙관적 반영 없음).
 * 요청 중에는 그 스위치만 잠그고 다른 스위치는 쓸 수 있다. 테마 칸과 같은 조회를 함께 쓴다.
 */
export function HomeSectionSettings() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: SITE_SETTINGS_QUERY_KEY,
    queryFn: fetchAdminSiteSettings,
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [savingKeys, setSavingKeys] = useState<ReadonlySet<HomeSectionKey>>(new Set());
  // ref는 같은 틱의 중복 누름을 막고, state는 화면 잠금을 그린다.
  const savingRef = useRef<Set<HomeSectionKey>>(new Set());
  const descriptionId = useId();

  function setSaving(key: HomeSectionKey, saving: boolean) {
    if (saving) savingRef.current.add(key);
    else savingRef.current.delete(key);
    setSavingKeys(new Set(savingRef.current));
  }

  async function toggle(section: Section, next: boolean) {
    if (savingRef.current.has(section.key)) return;
    setSaving(section.key, true);
    setNotice(null);
    try {
      const updated = await updateHomeSection(section.key, next);
      await mergeChangedField(queryClient, section.key, updated);
      // 켰을 때 입력한 데이터가 있는지는 조회하지 않는다. 요청한 값 그대로 알린다.
      setNotice({
        kind: 'status',
        text: next ? SHOWN_TEXT[section.key] : HIDDEN_TEXT[section.key],
      });
    } catch (error) {
      if (error instanceof SiteSettingsApiError && error.isSignedOut) return;
      setNotice({ kind: 'alert', text: MESSAGES.changeFailed });
    } finally {
      setSaving(section.key, false);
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
        savingKeys={savingKeys}
        onToggle={toggle}
      />
    </AdminCard>
  );
}

function Body({
  settings,
  descriptionId,
  savingKeys,
  onToggle,
}: {
  settings: ReturnType<typeof useQuery<SiteSettings>>;
  descriptionId: string;
  savingKeys: ReadonlySet<HomeSectionKey>;
  onToggle: (section: Section, next: boolean) => void;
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
  const current = settings.data;
  return (
    <div
      role="group"
      aria-label={GROUP_LABEL}
      aria-describedby={descriptionId}
      className="flex flex-col"
    >
      {SECTIONS.map((section) => {
        const checked = isShown(current, section.key);
        const Icon = section.icon;
        return (
          // 줄 사이에만 선을 긋는다(마지막 줄 아래는 없음). 스위치가 줄의 직계 자식이라 한 줄이 한 요소다.
          <div
            key={section.key}
            className="border-admin-line flex items-center gap-3 border-b py-3 last:border-b-0"
          >
            <Icon size={ROW_ICON_SIZE} aria-hidden="true" className="text-muted shrink-0" />
            <span className="text-b4-medium text-strong min-w-0 flex-1">{section.label}</span>
            <Switch
              label={section.name}
              checked={checked}
              disabled={savingKeys.has(section.key)}
              onToggle={() => onToggle(section, !checked)}
            />
          </div>
        );
      })}
    </div>
  );
}
