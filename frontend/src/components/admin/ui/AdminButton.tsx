'use client';

import type { LucideIcon } from 'lucide-react';
import {
  cloneElement,
  isValidElement,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useRefocusAfterPending } from '@/components/admin/use-refocus-after-pending';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

const ICON_SIZE = 18;

type AdminButtonVariant = 'primary' | 'secondary' | 'text' | 'danger';

type AdminButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: AdminButtonVariant;
  icon?: LucideIcon;
  /** 링크에 버튼 모양을 입힌다. 이벤트 합성·비활성 처리는 기존 Button이 맡는다. */
  asChild?: boolean;
};

// 기존 Button의 variant 위에 관리자 모양을 덧입힌다. 뒤에 오는 클래스가 같은 묶음의 앞 클래스를 이긴다(cn).
const VARIANT_CLASSES: Record<AdminButtonVariant, string> = {
  primary: 'bg-primary-strong text-on-primary',
  secondary: 'bg-surface border border-border-strong text-strong hover:bg-admin-active',
  text: 'bg-transparent text-body hover:bg-admin-active',
  danger: 'bg-status-danger-bg text-status-danger-text',
};

const COMMON_CLASSES = 'text-b5-medium min-h-11 rounded-admin-control px-4 py-2';

function withIcon(icon: LucideIcon | undefined, children: ReactNode): ReactNode {
  if (!icon) return children;
  const Icon = icon;
  return (
    <>
      <Icon size={ICON_SIZE} aria-hidden="true" />
      {children}
    </>
  );
}

export function AdminButton({
  variant = 'secondary',
  icon,
  asChild = false,
  className,
  children,
  onClick,
  ...props
}: AdminButtonProps) {
  const { remember } = useRefocusAfterPending(Boolean(props.disabled));
  const classes = cn(COMMON_CLASSES, VARIANT_CLASSES[variant], className);

  if (asChild && isValidElement<{ children?: ReactNode }>(children)) {
    const child = children as ReactElement<{ children?: ReactNode }>;
    const content = cloneElement(child, undefined, withIcon(icon, child.props.children));
    return (
      <Button asChild variant="primary" className={classes} onClick={onClick} {...props}>
        {content}
      </Button>
    );
  }

  return (
    <Button
      variant="primary"
      className={classes}
      onClick={(event) => {
        remember(event);
        onClick?.(event);
      }}
      {...props}
    >
      {withIcon(icon, children)}
    </Button>
  );
}
