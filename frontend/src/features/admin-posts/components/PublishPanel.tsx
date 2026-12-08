'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/format-date-time';
import {
  MAX_EXCERPT_LENGTH,
  type AdminCategory,
  type AdminPost,
  type EditorFields,
  type EditorMode,
} from '../lib/editor-fields';
import { STATE_LABELS } from './PostStateBadges';
import { TagInput } from './TagInput';

// 발행 패널 (지시서 M3-11 규약 10, 프론트 §7.3 PublishPanel). 글의 부가 필드와 상태를 모은다.
// 발행 글(revision)의 내용 필드는 "수정사항 발행 시 반영"이고, Featured·주소·예약 시각은 작업본을 거치지 않고 공개본에 바로
// 반영되는 "즉시 반영" 필드다(M3-12b2 규약 2·4~6): Featured는 토글, 주소·예약 시각은 버튼으로 확인창을 연다.

export const REFLECT_ON_PUBLISH = '수정사항 발행 시 반영';
const INSTANT_LABEL = '즉시 반영';
const FEATURED_RELEASE_HINT = '다른 글의 Featured는 해제됩니다.';

// :read-only는 select에도 맞는다(select는 편집 불가 요소). 그러면 카테고리 select의 글자가 흐려져 Light 대비가 4.5 밑이 되므로
// 읽기 전용 표시(opacity)는 input·textarea에만 건다.
const INPUT_CLASS =
  'text-b4 bg-input-bg text-body placeholder:text-input-placeholder border-border-strong w-full rounded-md border px-3 py-2 not-[select]:read-only:opacity-70';
const LABEL_CLASS = 'text-b5-medium text-strong';
const HINT_CLASS = 'text-b5 text-muted';
const INACTIVE_SUFFIX = ' (비활성)';
// 비활성 카테고리의 글은 공개 사이트에서 숨겨진다(M3-18 규약 16). 고를 수는 있으므로 선택 후에 알린다.
const INACTIVE_CATEGORY_HINT = '이 카테고리는 비활성이라 발행해도 공개 사이트에 보이지 않습니다.';

// 발행·폐기 요청 중에는 모든 입력을 잠근다(판정 8). 필드마다 넘기지 않고 패널 안에서 함께 읽는다.
const LockedContext = createContext(false);

/** 발행 글(revision)의 즉시 반영 필드 조작(M3-12b2 규약 2~6). 초안·새 글이면 없다(모든 필드를 한 번에 저장한다). */
export interface InstantControls {
  /** 서버 요청 중이거나 편집이 잠겨 있으면 true: 저장·다른 즉시 반영과 동시에 보내지 않는다(규약 2). */
  disabled: boolean;
  /** 체크박스에 보일 Featured 값(요청 중이면 고른 값). */
  featured: boolean;
  onFeaturedChange(checked: boolean): void;
  /** [주소 변경]: 주소 변경 확인창을 연다. */
  onChangeSlug(): void;
  /** [예약 변경]: 예약 시각 변경 확인창을 연다(예약 글만). */
  onChangeSchedule(): void;
}

/** "수정사항 발행 시 반영"과 구분되는 즉시 반영 표시. */
function InstantLabel() {
  return <span className="text-b5-medium text-primary-text">{INSTANT_LABEL}</span>;
}

function TextField({
  label,
  value,
  onChange,
  multiline,
  maxLength,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
  hint?: ReactNode;
}) {
  const inputId = useId();
  const locked = useContext(LockedContext);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className={LABEL_CLASS}>
        {label}
      </label>
      {multiline ? (
        <textarea
          id={inputId}
          value={value}
          rows={3}
          maxLength={maxLength}
          readOnly={locked}
          onChange={(event) => onChange(event.target.value)}
          className={INPUT_CLASS}
        />
      ) : (
        <input
          id={inputId}
          type="text"
          value={value}
          maxLength={maxLength}
          readOnly={locked}
          onChange={(event) => onChange(event.target.value)}
          className={INPUT_CLASS}
        />
      )}
      {hint}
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
        className={INPUT_CLASS}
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

function SlugField({
  slug,
  onChange,
  instant,
}: {
  slug: string;
  onChange: (slug: string) => void;
  instant?: InstantControls;
}) {
  if (!instant) {
    return (
      <TextField
        label="주소(slug)"
        value={slug}
        onChange={onChange}
        hint={<p className={HINT_CLASS}>비워 두면 제목으로 만듭니다.</p>}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={LABEL_CLASS}>주소(slug)</span>
        <InstantLabel />
      </div>
      <p className="text-b5 text-body wrap-anywhere">/blog/{slug}</p>
      <Button
        variant="outline"
        className="text-b5-medium self-start px-3 py-1.5"
        disabled={instant.disabled}
        onClick={instant.onChangeSlug}
      >
        주소 변경
      </Button>
    </div>
  );
}

/**
 * 즉시 반영 요청 중에는 체크박스가 비활성이라 브라우저가 포커스를 문서로 옮길 수 있다. 키보드로 바꾼 경우를 위해
 * 바꿀 때 포커스가 있었으면 요청이 끝난 뒤 체크박스로 돌려준다(규약 10). 돌려주는 함수는 바꿀 때 부른다.
 */
function useRefocusAfterRequest(target: RefObject<HTMLInputElement | null>, disabled: boolean) {
  const hadFocus = useRef(false);
  useEffect(() => {
    if (disabled || !hadFocus.current) return;
    hadFocus.current = false;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (lost) target.current?.focus();
  }, [disabled, target]);
  return (changed: HTMLInputElement) => {
    hadFocus.current = document.activeElement === changed;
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
  const checkboxId = useId();
  const hintId = useId();
  const locked = useContext(LockedContext);
  const disabled = locked || Boolean(instant?.disabled);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const rememberFocus = useRefocusAfterRequest(checkboxRef, disabled);

  function change(box: HTMLInputElement) {
    if (!instant) {
      onChange(box.checked);
      return;
    }
    rememberFocus(box);
    instant.onFeaturedChange(box.checked);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={checkboxRef}
          id={checkboxId}
          type="checkbox"
          checked={instant ? instant.featured : checked}
          disabled={disabled}
          aria-describedby={instant ? hintId : undefined}
          onChange={(event) => change(event.currentTarget)}
          className="accent-primary-strong size-4"
        />
        <label htmlFor={checkboxId} className={LABEL_CLASS}>
          Featured
        </label>
        {instant && <InstantLabel />}
      </div>
      {instant && (
        <p id={hintId} className={HINT_CLASS}>
          {FEATURED_RELEASE_HINT}
        </p>
      )}
    </div>
  );
}

function CoverField({
  value,
  onChange,
  onPick,
}: {
  value: string;
  onChange: (value: string) => void;
  /** [이미지 선택]: 이미지 선택 창을 연다. 창은 에디터가 하나만 둔다. */
  onPick: () => void;
}) {
  const locked = useContext(LockedContext);
  return (
    <div className="flex flex-col gap-2">
      {value && (
        // eslint-disable-next-line @next/next/no-img-element -- 직접 입력한 주소일 수 있어 최적화 대상이 아니다
        <img
          src={value}
          alt="커버 미리보기"
          className="border-border aspect-video w-full rounded-md border object-cover"
        />
      )}
      <TextField label="커버 이미지 URL" value={value} onChange={onChange} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="text-b5-medium px-3 py-1.5"
          disabled={locked}
          onClick={onPick}
        >
          이미지 선택
        </Button>
        <Button
          variant="outline"
          className="text-b5-medium px-3 py-1.5"
          disabled={locked}
          onClick={() => onChange('')}
        >
          커버 없음
        </Button>
      </div>
    </div>
  );
}

/** 예약 글의 [예약 변경](규약 6). 이미 공개된 글은 발행일만 보인다. */
function ScheduleChange({ instant }: { instant: InstantControls }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        className="text-b5-medium px-3 py-1.5"
        disabled={instant.disabled}
        onClick={instant.onChangeSchedule}
      >
        예약 변경
      </Button>
      <InstantLabel />
    </div>
  );
}

function PostStatus({ post, instant }: { post: AdminPost | null; instant?: InstantControls }) {
  const label = post ? STATE_LABELS[post.state] : '새 글';
  const publishedAt = post?.publishedAt ? formatDateTime(post.publishedAt) : '-';
  const scheduled = post?.state === 'SCHEDULED';
  return (
    <div className="flex flex-col gap-2">
      <dl className="text-b5 text-body grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted">상태</dt>
        <dd>{label}</dd>
        <dt className="text-muted">{scheduled ? '예약 시각' : '발행일'}</dt>
        <dd>{publishedAt}</dd>
      </dl>
      {scheduled && instant && <ScheduleChange instant={instant} />}
    </div>
  );
}

export interface PublishPanelProps {
  mode: EditorMode;
  post: AdminPost | null;
  fields: EditorFields;
  categories: AdminCategory[];
  onEdit: (patch: Partial<EditorFields>) => void;
  actions: ReactNode;
  /** 발행·폐기 요청 중이면 true. 모든 입력을 잠근다. */
  locked: boolean;
  /** 커버의 [이미지 선택]을 눌렀을 때. */
  onPickCover: () => void;
  /** 발행 글(revision)의 즉시 반영 필드 조작. 초안·새 글이면 넘기지 않는다. */
  instant?: InstantControls;
}

export function PublishPanel({
  mode,
  post,
  fields,
  categories,
  onEdit,
  actions,
  locked,
  onPickCover,
  instant,
}: PublishPanelProps) {
  const reflectHint =
    mode === 'revision' ? <p className={HINT_CLASS}>{REFLECT_ON_PUBLISH}</p> : undefined;
  return (
    <LockedContext.Provider value={locked}>
      <aside aria-label="발행 설정" className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <PostStatus post={post} instant={instant} />
          <div className="flex flex-wrap gap-2">{actions}</div>
        </div>
        <SlugField slug={fields.slug} onChange={(slug) => onEdit({ slug })} instant={instant} />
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
        <TextField
          label="요약"
          value={fields.excerpt}
          multiline
          maxLength={MAX_EXCERPT_LENGTH}
          onChange={(excerpt) => onEdit({ excerpt })}
          hint={
            <div className="flex justify-between gap-2">
              {reflectHint ?? <span />}
              <p className={HINT_CLASS}>
                {fields.excerpt.length}/{MAX_EXCERPT_LENGTH}
              </p>
            </div>
          }
        />
        <CoverField
          value={fields.coverImageUrl}
          onChange={(coverImageUrl) => onEdit({ coverImageUrl })}
          onPick={onPickCover}
        />
        <FeaturedField
          checked={fields.isFeatured}
          onChange={(isFeatured) => onEdit({ isFeatured })}
          instant={instant}
        />
        <TextField
          label="SEO 제목"
          value={fields.seoTitle}
          onChange={(seoTitle) => onEdit({ seoTitle })}
          hint={reflectHint}
        />
        <TextField
          label="SEO 설명"
          value={fields.seoDescription}
          multiline
          onChange={(seoDescription) => onEdit({ seoDescription })}
          hint={reflectHint}
        />
      </aside>
    </LockedContext.Provider>
  );
}
