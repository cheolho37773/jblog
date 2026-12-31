'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Briefcase, House, Mail, User, type LucideIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Notices, type Notice } from '@/components/admin/Notices';
import { AdminCard } from '@/components/admin/ui/AdminCard';
import { MENUS, type Menu, type SiteMenuKey } from '@/components/layout/menus';
import { Switch } from '@/components/ui/Switch';
import {
  fetchAdminSiteMenus,
  SITE_MENU_QUERY_KEY,
  SiteMenuApiError,
  updateSiteMenu,
  type SiteMenu,
} from '../lib/site-menu-api';

const MESSAGES = {
  description:
    '끈 메뉴는 공개 사이트의 상단 메뉴·모바일 메뉴·Footer Quick Link에서만 빠집니다. 페이지는 주소로 계속 열립니다.',
  loading: '메뉴 설정을 불러오고 있습니다…',
  loadFailed: '메뉴 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  changeFailed: '메뉴 설정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.',
  homeHelp: 'Home을 꺼도 로고를 누르면 홈으로 갑니다.',
  shown: (label: string) => `${label} 메뉴를 공개 메뉴에 표시합니다.`,
  hidden: (label: string) => `${label} 메뉴를 공개 메뉴에서 숨겼습니다.`,
} as const;

const ROW_ICON_SIZE = 20;

const MENU_ICONS: Record<SiteMenuKey, LucideIcon> = {
  HOME: House,
  BLOG: BookOpen,
  PROJECTS: Briefcase,
  ABOUT: User,
  CONTACT: Mail,
};

/** 응답에 없는 키는 켜진 것으로 본다(백엔드 규약: 행이 없으면 켜짐). 모르는 키는 MENUS에 없어 그려지지 않는다. */
function isMenuActive(items: readonly SiteMenu[], key: SiteMenuKey): boolean {
  return items.find((item) => item.key === key)?.isActive ?? true;
}

function MenuRow({
  menu,
  checked,
  disabled,
  onToggle,
}: {
  menu: Menu;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const helpId = useId();
  const hasHelp = menu.key === 'HOME';
  const Icon = MENU_ICONS[menu.key];
  return (
    // 줄 사이에만 선을 긋는다(마지막 줄 아래는 없음). 도움말은 글 칸 안에 둬 아이콘·스위치가 줄의 직계 자식이 된다.
    <li className="border-admin-line flex items-center gap-3 border-b py-3 last:border-b-0">
      <Icon size={ROW_ICON_SIZE} aria-hidden="true" className="text-muted shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-b4-medium text-strong">{menu.label}</span>
        <span className="text-b5 text-muted wrap-anywhere">{menu.href}</span>
        {hasHelp && (
          <p id={helpId} className="text-b5 text-muted">
            {MESSAGES.homeHelp}
          </p>
        )}
      </div>
      <Switch
        label={`${menu.label} 표시`}
        checked={checked}
        disabled={disabled}
        describedBy={hasHelp ? helpId : undefined}
        onToggle={onToggle}
      />
    </li>
  );
}

/**
 * 관리자 메뉴 설정 화면 (지시서 M3-20, 프론트 §7.2). 공개 메뉴(Home·Blog·Projects·About·Contact)를 켜고 끈다.
 * 확인창 없이 바로 요청하고, 응답을 받은 뒤에 화면을 바꾼다. 결과 안내는 다음 스위치를 누를 때 지운다.
 */
export function SiteMenuSettings() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: SITE_MENU_QUERY_KEY, queryFn: fetchAdminSiteMenus });
  const [notice, setNotice] = useState<Notice | null>(null);
  // 스위치마다 자기 요청이 끝나야 풀린다. ref는 같은 틱의 재클릭을 막고, state는 화면 잠금을 그린다.
  const pendingRef = useRef(new Set<SiteMenuKey>());
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<SiteMenuKey>>(new Set());

  function markPending(key: SiteMenuKey, on: boolean) {
    if (on) pendingRef.current.add(key);
    else pendingRef.current.delete(key);
    setPendingKeys(new Set(pendingRef.current));
  }

  // 진행 중인 목록 조회를 먼저 취소한다. 늦게 도착한 옛 응답이 방금 반영한 값을 되돌리면 안 된다.
  async function applyResponse(updated: SiteMenu) {
    await queryClient.cancelQueries({ queryKey: SITE_MENU_QUERY_KEY });
    queryClient.setQueryData<SiteMenu[]>(SITE_MENU_QUERY_KEY, (current = []) =>
      current.some((item) => item.key === updated.key)
        ? current.map((item) => (item.key === updated.key ? updated : item))
        : [...current, updated],
    );
  }

  async function toggle(menu: Menu, current: boolean) {
    if (pendingRef.current.has(menu.key)) return;
    setNotice(null);
    markPending(menu.key, true);
    try {
      const updated = await updateSiteMenu(menu.key, !current);
      await applyResponse(updated);
      setNotice({
        kind: 'status',
        text: updated.isActive ? MESSAGES.shown(menu.label) : MESSAGES.hidden(menu.label),
      });
    } catch (error) {
      if (error instanceof SiteMenuApiError && error.isSignedOut) return;
      setNotice({ kind: 'alert', text: MESSAGES.changeFailed });
    } finally {
      markPending(menu.key, false);
    }
  }

  return (
    <AdminCard className="flex flex-col gap-4">
      <h2 className="text-b4-medium text-strong">공개 메뉴</h2>
      <p className="text-b5 text-muted">{MESSAGES.description}</p>
      <Notices notice={notice} />
      <ListBody list={list} pendingKeys={pendingKeys} onToggle={toggle} />
    </AdminCard>
  );
}

function ListBody({
  list,
  pendingKeys,
  onToggle,
}: {
  list: ReturnType<typeof useQuery<SiteMenu[]>>;
  pendingKeys: ReadonlySet<SiteMenuKey>;
  onToggle: (menu: Menu, current: boolean) => void;
}) {
  if (list.isPending) {
    return (
      <p aria-live="polite" className="text-b5 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (list.isError) {
    if (list.error instanceof SiteMenuApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b5 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {MENUS.map((menu) => {
        const checked = isMenuActive(list.data, menu.key);
        return (
          <MenuRow
            key={menu.key}
            menu={menu}
            checked={checked}
            disabled={pendingKeys.has(menu.key)}
            onToggle={() => onToggle(menu, checked)}
          />
        );
      })}
    </ul>
  );
}
