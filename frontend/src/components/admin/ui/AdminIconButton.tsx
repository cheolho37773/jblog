'use client';

import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { useRefocusAfterPending } from '@/components/admin/use-refocus-after-pending';
import { cn } from '@/lib/cn';

const ICON_SIZE = 19;

// 터치 타겟 44. 같은 배경 위 muted 글자는 대비가 모자라 마우스를 올리면 글자도 strong으로 바꾼다.
const ICON_BUTTON_CLASSES =
  'text-muted rounded-admin-control hover:bg-admin-active hover:text-strong inline-flex size-11 items-center justify-center disabled:opacity-50 aria-disabled:opacity-50';

type AdminIconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'title' | 'children'
> & {
  /** aria-label이자 마우스 안내(title). 대상 이름을 포함한다. 예: "첫 글 편집" */
  label: string;
  icon: LucideIcon;
  /** 메뉴 같은 부품이 위치·포커스를 다루도록 버튼 요소를 내보낸다. */
  ref?: Ref<HTMLButtonElement>;
};

export function AdminIconButton({
  label,
  icon: Icon,
  className,
  type = 'button',
  onClick,
  ...props
}: AdminIconButtonProps) {
  const { remember } = useRefocusAfterPending(Boolean(props.disabled));
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(ICON_BUTTON_CLASSES, className)}
      onClick={(event) => {
        remember(event);
        onClick?.(event);
      }}
      {...props}
    >
      <Icon size={ICON_SIZE} aria-hidden="true" />
    </button>
  );
}

type AdminIconLinkProps = {
  label: string;
  icon: LucideIcon;
  href: string;
  className?: string;
  /** 주면 페이지 이동 대신 이 이름으로 파일을 받는 일반 <a download>로 그린다. */
  download?: string;
};

export function AdminIconLink({
  label,
  icon: Icon,
  href,
  className,
  download,
}: AdminIconLinkProps) {
  const classes = cn(ICON_BUTTON_CLASSES, className);
  const icon = <Icon size={ICON_SIZE} aria-hidden="true" />;
  // 파일 받기는 앱 안 이동이 아니므로 Next Link(미리 불러오기·클라이언트 이동)를 쓰지 않는다.
  if (download !== undefined) {
    return (
      <a href={href} download={download} aria-label={label} title={label} className={classes}>
        {icon}
      </a>
    );
  }
  return (
    <Link href={href} aria-label={label} title={label} className={classes}>
      {icon}
    </Link>
  );
}
