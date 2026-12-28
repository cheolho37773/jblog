'use client';

import { Pencil, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ActionMenu } from '@/components/admin/ui/ActionMenu';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { AdminCard } from '@/components/admin/ui/AdminCard';
import { AdminIconButton, AdminIconLink } from '@/components/admin/ui/AdminIconButton';
import { AdminTabs } from '@/components/admin/ui/AdminTabs';
import { StatusTag } from '@/components/admin/ui/StatusTag';

const BUTTON_VARIANTS = ['primary', 'secondary', 'text', 'danger'] as const;
const STATUS_TONES = ['success', 'warning', 'neutral', 'draft', 'info', 'danger'] as const;
const TABS = [
  { value: 'all', label: '전체' },
  { value: 'draft', label: '작업 중' },
  { value: 'published', label: '발행됨' },
] as const;
const TYPOGRAPHY_SAMPLES = [
  { className: 'text-admin-title', text: 'text-admin-title 관리자 화면 제목' },
  { className: 'text-admin-group', text: 'text-admin-group 그룹 이름·상태' },
  { className: 'text-login-title', text: 'text-login-title 로그인 제목' },
  { className: 'text-login-brand', text: 'text-login-brand 로그인 문구' },
  { className: 'text-login-logo font-jakarta', text: 'jblog' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-admin-group text-muted">{title}</h2>
      {children}
    </section>
  );
}

/** 관리자 공통 부품(M4-U1)을 한 화면에 모아 보는 개발용 페이지 */
export function AdminUiPreview() {
  const [lastAction, setLastAction] = useState('없음');
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('all');
  const [confirming, setConfirming] = useState(false);

  const record = (name: string) => () => setLastAction(name);
  const plainItems = (prefix: string) => [
    { label: '실행', onSelect: record(`${prefix} 실행`) },
    { label: '이름 바꾸기', onSelect: record(`${prefix} 이름 바꾸기`) },
    { label: '비활성 작업', onSelect: record(`${prefix} 비활성`), disabled: true },
  ];

  return (
    <main
      data-testid="admin-ui-preview"
      className="bg-admin-canvas text-body flex min-h-screen flex-col gap-8 p-4 tablet:p-8"
    >
      <h1 className="text-admin-title text-strong">Admin UI</h1>

      <Section title="버튼 (기본 · 비활성)">
        <div className="flex flex-wrap items-center gap-3">
          {BUTTON_VARIANTS.map((variant) => (
            <AdminButton
              key={variant}
              variant={variant}
              icon={variant === 'primary' ? Plus : undefined}
            >
              {variant}
            </AdminButton>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {BUTTON_VARIANTS.map((variant) => (
            <AdminButton key={variant} variant={variant} disabled>
              {variant} 꺼짐
            </AdminButton>
          ))}
          <AdminButton asChild variant="secondary">
            <a href="#admin-ui-link">링크 버튼</a>
          </AdminButton>
        </div>
      </Section>

      <Section title="아이콘 버튼 · 링크">
        <div className="flex items-center gap-3">
          <AdminIconButton label="첫 글 편집" icon={Pencil} />
          <AdminIconButton label="꺼진 편집" icon={Pencil} disabled />
          <AdminIconLink label="첫 글 보기" icon={Pencil} href="#admin-ui-link" />
        </div>
      </Section>

      <Section title="상태 표시">
        <div className="flex flex-wrap items-center gap-3">
          {STATUS_TONES.map((tone) => (
            <StatusTag key={tone} tone={tone}>
              {tone}
            </StatusTag>
          ))}
          <StatusTag tone="neutral" dot={false}>
            점 없음
          </StatusTag>
        </div>
      </Section>

      <Section title="카드 · 탭">
        <AdminCard aria-label="예제 카드" className="flex flex-col gap-4">
          <AdminTabs label="글 상태" tabs={TABS} value={tab} onChange={setTab} />
          <p className="text-b5 text-body">선택한 탭: {tab}</p>
          <div className="flex items-center gap-3">
            <span className="text-b5 text-body">일반 위치</span>
            <ActionMenu
              label="예제 작업 더 보기"
              items={[
                { label: '미리보기', href: '#admin-ui-link' },
                { label: '실행', onSelect: record('일반 실행') },
                { label: '비활성 작업', onSelect: record('일반 비활성'), disabled: true },
                { label: '삭제', tone: 'danger', onSelect: () => setConfirming(true) },
              ]}
            />
          </div>
        </AdminCard>
      </Section>

      <Section title="가로 스크롤 표 안의 메뉴">
        <div className="bg-surface border-admin-line overflow-x-auto rounded-lg border">
          <table className="text-b5 w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-admin-line text-muted border-b">
                <th scope="col" className="px-4 py-2">
                  제목
                </th>
                <th scope="col" className="px-4 py-2">
                  상태
                </th>
                <th scope="col" className="px-4 py-2">
                  작업
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="px-4 py-2">표 안의 글</td>
                <td className="px-4 py-2">
                  <StatusTag tone="success">발행됨</StatusTag>
                </td>
                <td className="px-4 py-2">
                  <ActionMenu label="표 안 작업 더 보기" items={plainItems('표')} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="타이포">
        <div className="flex flex-col gap-2">
          {TYPOGRAPHY_SAMPLES.map((sample) => (
            <p key={sample.className} className={`${sample.className} text-strong`}>
              {sample.text}
            </p>
          ))}
        </div>
      </Section>

      <p className="text-b5 text-body">
        마지막 작업: <span data-testid="admin-ui-last-action">{lastAction}</span>
      </p>

      {/* 화면 오른쪽 아래 끝: 메뉴가 위쪽·왼쪽으로 뒤집히는지 본다 */}
      <div className="fixed right-2 bottom-2">
        <ActionMenu label="끝 작업 더 보기" items={plainItems('끝')} />
      </div>

      {confirming ? (
        <ConfirmDialog
          title="삭제할까요?"
          description="예제 항목입니다. 실제로 지워지지 않습니다."
          onConfirm={() => {
            setConfirming(false);
            setLastAction('일반 삭제');
          }}
          onCancel={() => setConfirming(false)}
        />
      ) : null}
    </main>
  );
}
