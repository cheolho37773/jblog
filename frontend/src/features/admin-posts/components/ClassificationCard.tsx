'use client';

import { useContext, useEffect, useId, useRef, type RefObject } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { ADMIN_INPUT_CLASS } from '@/components/admin/ui/input-class';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { Switch } from '@/components/ui/Switch';
import { formatDateTime } from '@/lib/format-date-time';
import type { AdminCategory, AdminPost, EditorFields } from '../lib/editor-fields';
import {
  HINT_CLASS,
  INLINE_ACTION_CLASS,
  InstantLabel,
  LABEL_CLASS,
  LockedContext,
  type InstantControls,
} from './panel-fields';
import { TagInput } from './TagInput';

// 분류 카드 (지시서 M4-U6 규약 12): 발행일·예약 시각 → 카테고리 → 태그 → Featured.

const FEATURED_LABEL = 'Featured';
const FEATURED_RELEASE_HINT = '다른 글의 Featured는 해제됩니다.';
const INACTIVE_SUFFIX = ' (비활성)';
// 비활성 카테고리의 글은 공개 사이트에서 숨겨진다(M3-18 규약 16). 고를 수는 있으므로 선택 후에 알린다.
const INACTIVE_CATEGORY_HINT = '이 카테고리는 비활성이라 발행해도 공개 사이트에 보이지 않습니다.';

/** 발행일(예약 글은 예약 시각). 예약 글만 [예약 변경]으로 바꿀 수 있고, 바꾸면 공개본에 바로 반영된다. */
function PublishedAt({ post, instant }: { post: AdminPost; instant?: InstantControls }) {
  const scheduled = post.state === 'SCHEDULED';
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6">
      <dl className="flex flex-col gap-1">
        <dt className="flex flex-wrap items-center gap-2">
          <span className={LABEL_CLASS}>{scheduled ? '예약 시각' : '발행일'}</span>
          {scheduled && instant && <InstantLabel />}
        </dt>
        <dd className="text-b5 text-body">
          {post.publishedAt ? formatDateTime(post.publishedAt) : '-'}
        </dd>
      </dl>
      {scheduled && instant && (
        <AdminButton
          variant="text"
          className={INLINE_ACTION_CLASS}
          disabled={instant.disabled}
          onClick={instant.onChangeSchedule}
        >
          예약 변경
        </AdminButton>
      )}
    </div>
  );
}

function CategorySelect({
  categories,
  value,
  onChange,
}: {
  categories: AdminCategory[];
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const selectId = useId();
  const hintId = useId();
  const locked = useContext(LockedContext);
  const selected = categories.find((category) => category.id === value);
  const selectedInactive = selected !== undefined && !selected.isActive;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={selectId} className={LABEL_CLASS}>
        카테고리
      </label>
      <select
        id={selectId}
        value={value === null ? '' : String(value)}
        disabled={locked}
        aria-describedby={selectedInactive ? hintId : undefined}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
        className={ADMIN_INPUT_CLASS}
      >
        <option value="">카테고리 없음</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.isActive ? category.name : `${category.name}${INACTIVE_SUFFIX}`}
          </option>
        ))}
      </select>
      {selectedInactive && (
        <p id={hintId} className={HINT_CLASS}>
          {INACTIVE_CATEGORY_HINT}
        </p>
      )}
    </div>
  );
}

/**
 * 즉시 반영 요청 중에는 스위치가 비활성이라 브라우저가 포커스를 문서로 옮길 수 있다. 키보드로 바꾼 경우를 위해
 * 바꿀 때 포커스가 있었으면 요청이 끝난 뒤 스위치로 돌려준다(M3-12b2 규약 10). 돌려주는 함수는 바꿀 때 부른다.
 */
function useRefocusAfterRequest(target: RefObject<HTMLButtonElement | null>, disabled: boolean) {
  const hadFocus = useRef(false);
  useEffect(() => {
    if (disabled || !hadFocus.current) return;
    hadFocus.current = false;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (lost) target.current?.focus();
  }, [disabled, target]);
  return () => {
    hadFocus.current = document.activeElement === target.current;
  };
}

function FeaturedField({
  checked,
  onChange,
  instant,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  instant?: InstantControls;
}) {
  const hintId = useId();
  const locked = useContext(LockedContext);
  const disabled = locked || Boolean(instant?.disabled);
  const shownChecked = instant ? instant.featured : checked;
  const switchRef = useRef<HTMLButtonElement>(null);
  const rememberFocus = useRefocusAfterRequest(switchRef, disabled);

  function toggle() {
    if (!instant) {
      onChange(!shownChecked);
      return;
    }
    rememberFocus();
    instant.onFeaturedChange(!shownChecked);
  }

  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          {/* 스위치가 aria-label로 같은 이름을 가져 두 번 읽히지 않게 숨긴다. */}
          <span aria-hidden="true" className={LABEL_CLASS}>
            {FEATURED_LABEL}
          </span>
          {instant && <InstantLabel />}
        </div>
        {instant && (
          <p id={hintId} className={HINT_CLASS}>
            {FEATURED_RELEASE_HINT}
          </p>
        )}
      </div>
      <Switch
        ref={switchRef}
        label={FEATURED_LABEL}
        checked={shownChecked}
        disabled={disabled}
        describedBy={instant ? hintId : undefined}
        onToggle={toggle}
      />
    </div>
  );
}

export function ClassificationCard({
  post,
  fields,
  categories,
  onEdit,
  instant,
}: {
  post: AdminPost | null;
  fields: EditorFields;
  categories: AdminCategory[];
  onEdit: (patch: Partial<EditorFields>) => void;
  instant?: InstantControls;
}) {
  const locked = useContext(LockedContext);
  return (
    <PanelCard title="분류">
      {post && post.state !== 'DRAFT' && <PublishedAt post={post} instant={instant} />}
      <CategorySelect
        categories={categories}
        value={fields.categoryId}
        onChange={(categoryId) => onEdit({ categoryId })}
      />
      <TagInput
        label="태그"
        tags={fields.tags}
        locked={locked}
        onChange={(tags) => onEdit({ tags })}
      />
      <FeaturedField
        checked={fields.isFeatured}
        onChange={(isFeatured) => onEdit({ isFeatured })}
        instant={instant}
      />
    </PanelCard>
  );
}
