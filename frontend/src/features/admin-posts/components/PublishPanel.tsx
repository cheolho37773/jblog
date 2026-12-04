'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';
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
// 발행 글(revision)에서 slug·Featured는 즉시 반영 필드라 여기서 바꾸지 않는다(M3-12). 내용 필드는 "수정사항 발행 시 반영".

export const REFLECT_ON_PUBLISH = '수정사항 발행 시 반영';

const INPUT_CLASS =
  'text-b4 bg-input-bg text-body placeholder:text-input-placeholder border-border-strong w-full rounded-md border px-3 py-2 read-only:opacity-70';
const LABEL_CLASS = 'text-b5-medium text-strong';
const HINT_CLASS = 'text-b5 text-muted';

// 발행·폐기 요청 중에는 모든 입력을 잠근다(판정 8). 필드마다 넘기지 않고 패널 안에서 함께 읽는다.
const LockedContext = createContext(false);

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
  const locked = useContext(LockedContext);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={selectId} className={LABEL_CLASS}>
        카테고리
      </label>
      <select
        id={selectId}
        value={value === null ? '' : String(value)}
        disabled={locked}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
        className={INPUT_CLASS}
      >
        <option value="">카테고리 없음</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function SlugField({
  mode,
  slug,
  onChange,
}: {
  mode: EditorMode;
  slug: string;
  onChange: (slug: string) => void;
}) {
  if (mode !== 'revision') {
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
      <span className={LABEL_CLASS}>주소(slug)</span>
      <p className="text-b5 text-body wrap-anywhere">/blog/{slug}</p>
      <p className={HINT_CLASS}>발행된 글의 주소는 여기서 바꾸지 않습니다.</p>
    </div>
  );
}

function FeaturedField({
  mode,
  checked,
  onChange,
}: {
  mode: EditorMode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const checkboxId = useId();
  const locked = useContext(LockedContext);
  const readOnly = mode === 'revision';
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <input
          id={checkboxId}
          type="checkbox"
          checked={checked}
          disabled={readOnly || locked}
          onChange={(event) => onChange(event.target.checked)}
          className="accent-primary-strong size-4"
        />
        <label htmlFor={checkboxId} className={LABEL_CLASS}>
          Featured
        </label>
      </div>
      {readOnly && <p className={HINT_CLASS}>발행된 글의 Featured는 여기서 바꾸지 않습니다.</p>}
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

function PostStatus({ post }: { post: AdminPost | null }) {
  const label = post ? STATE_LABELS[post.state] : '새 글';
  const publishedAt = post?.publishedAt ? formatDateTime(post.publishedAt) : '-';
  return (
    <dl className="text-b5 text-body grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      <dt className="text-muted">상태</dt>
      <dd>{label}</dd>
      <dt className="text-muted">{post?.state === 'SCHEDULED' ? '예약 시각' : '발행일'}</dt>
      <dd>{publishedAt}</dd>
    </dl>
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
}: PublishPanelProps) {
  const reflectHint =
    mode === 'revision' ? <p className={HINT_CLASS}>{REFLECT_ON_PUBLISH}</p> : undefined;
  return (
    <LockedContext.Provider value={locked}>
      <aside aria-label="발행 설정" className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <PostStatus post={post} />
          <div className="flex flex-wrap gap-2">{actions}</div>
        </div>
        <SlugField mode={mode} slug={fields.slug} onChange={(slug) => onEdit({ slug })} />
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
          mode={mode}
          checked={fields.isFeatured}
          onChange={(isFeatured) => onEdit({ isFeatured })}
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
