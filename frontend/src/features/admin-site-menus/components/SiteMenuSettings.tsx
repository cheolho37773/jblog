'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { MENUS, type Menu, type SiteMenuKey } from '@/components/layout/menus';
import { cn } from '@/lib/cn';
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

type Notice = { kind: 'status' | 'alert'; text: string };

/** 응답에 없는 키는 켜진 것으로 본다(백엔드 규약: 행이 없으면 켜짐). 모르는 키는 MENUS에 없어 그려지지 않는다. */
function isMenuActive(items: readonly SiteMenu[], key: SiteMenuKey): boolean {
  return items.find((item) => item.key === key)?.isActive ?? true;
}

/** 스위치 모양은 카테고리 화면 활성 스위치와 같다. */
function MenuSwitch({
  menu,
  checked,
  disabled,
  describedBy,
  onToggle,
}: {
  menu: Menu;
  checked: boolean;
  disabled: boolean;
  describedBy?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${menu.label} 표시`}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full after:absolute after:-inset-2 after:content-[""] disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary-strong' : 'bg-toggle-track',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'bg-toggle-knob shadow-toggle absolute top-0.5 left-0.5 size-6 rounded-full transition-transform duration-200 ease-in-out',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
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
  return (
    <li className="border-border flex flex-col gap-1 px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col">
          <span className="text-b4-medium text-strong">{menu.label}</span>
          <span className="text-b5 text-muted wrap-anywhere">{menu.href}</span>
        </div>
        <MenuSwitch
          menu={menu}
          checked={checked}
          disabled={disabled}
          describedBy={hasHelp ? helpId : undefined}
          onToggle={onToggle}
        />
      </div>
      {hasHelp && (
        <p id={helpId} className="text-b5 text-muted">
          {MESSAGES.homeHelp}
        </p>
      )}
    </li>
  );
}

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
    <section className="flex max-w-2xl flex-col gap-6">
      <h1 className="text-h1 text-strong">메뉴 설정</h1>
      <p className="text-b4 text-muted">{MESSAGES.description}</p>
      <Notices notice={notice} />
      <ListBody list={list} pendingKeys={pendingKeys} onToggle={toggle} />
    </section>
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
      <p aria-live="polite" className="text-b4 text-muted">
        {MESSAGES.loading}
      </p>
    );
  }
  if (list.isError) {
    if (list.error instanceof SiteMenuApiError && list.error.isSignedOut) return null;
    return (
      <p role="alert" className="text-b4 text-danger">
        {MESSAGES.loadFailed}
      </p>
    );
  }
  return (
    <ul className="border-border divide-border divide-y rounded-lg border">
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
