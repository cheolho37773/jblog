import { useEffect, useRef, type ChangeEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { describeSocialLink, SOCIAL_TYPES, type SocialType } from '@/lib/social-link';
import { linkAddId, linkRemoveId, linkTypeId, linkUrlId } from '../lib/profile-field-order';
import { SOCIAL_LINK_MAX_COUNT, type SocialLinkInput } from '../lib/profile-form';
import { MESSAGES } from '../lib/profile-messages';
import type { SocialRow } from '../lib/use-profile-form';
import { FormField } from '@/components/admin/FormField';

const SELECT_CLASS =
  'text-b4 bg-input-bg text-body border-border-strong h-12.5 w-full rounded-md border px-3 tablet:w-40 tablet:shrink-0';

/** 추가·삭제 뒤 포커스를 보낼 곳(규약 14). 줄이 다시 그려진 뒤에 옮긴다. */
type FocusTarget = { type: 'row-type'; key: number } | { type: 'row-remove'; index: number };

type SocialLinksFieldProps = {
  /** 입력 요소 id의 공통 접두 */
  idBase: string;
  rows: readonly SocialRow[];
  /** 줄의 key → 오류 문구 */
  errors: Record<number, string>;
  onAdd: () => number;
  onRemove: (key: number) => void;
  onChange: (key: number, change: Partial<SocialLinkInput>) => void;
};

function LinkRow({
  idBase,
  row,
  position,
  error,
  onRemove,
  onChange,
}: {
  idBase: string;
  row: SocialRow;
  /** 1부터 세는 줄 번호 */
  position: number;
  error?: string;
  onRemove: () => void;
  onChange: (change: Partial<SocialLinkInput>) => void;
}) {
  return (
    // 모바일: 종류·삭제가 윗줄, 주소가 아랫줄(순서는 DOM 그대로 종류·주소·삭제). 태블릿부터 한 줄.
    <li className="tablet:flex tablet:items-start grid grid-cols-[1fr_auto] gap-2">
      <select
        id={linkTypeId(idBase, row.key)}
        aria-label={`${position}번째 링크 종류`}
        value={row.type}
        className={SELECT_CLASS}
        onChange={(event: ChangeEvent<HTMLSelectElement>) =>
          onChange({ type: event.target.value as SocialType })
        }
      >
        {SOCIAL_TYPES.map((type) => (
          <option key={type} value={type}>
            {describeSocialLink(type).label}
          </option>
        ))}
      </select>
      <FormField
        id={linkUrlId(idBase, row.key)}
        label={`${position}번째 링크 URL`}
        hideLabel
        className="tablet:order-none tablet:col-span-1 tablet:flex-1 order-3 col-span-2 min-w-0"
        value={row.url}
        error={error}
        onChange={(url) => onChange({ url })}
      />
      <Button
        id={linkRemoveId(idBase, row.key)}
        variant="outline"
        className="text-b5-medium tablet:order-none h-12.5 order-2 px-4"
        aria-label={`${position}번째 링크 삭제`}
        onClick={onRemove}
      >
        삭제
      </Button>
    </li>
  );
}

/** 소셜 링크 줄 목록 (지시서 M4-08b 규약 13·14). 공개 화면 순서는 줄 순서이고 순서를 바꾸는 버튼은 없다. */
export function SocialLinksField({
  idBase,
  rows,
  errors,
  onAdd,
  onRemove,
  onChange,
}: SocialLinksFieldProps) {
  const pendingFocus = useRef<FocusTarget | null>(null);
  const full = rows.length >= SOCIAL_LINK_MAX_COUNT;

  // 줄이 바뀐 뒤(다시 그려진 뒤)에 포커스를 옮긴다. 지운 줄의 버튼은 이미 사라져 있다.
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    if (target.type === 'row-type') {
      document.getElementById(linkTypeId(idBase, target.key))?.focus();
      return;
    }
    const row = rows[target.index] ?? rows.at(-1);
    if (row) document.getElementById(linkRemoveId(idBase, row.key))?.focus();
    else document.getElementById(linkAddId(idBase))?.focus();
  });

  function add() {
    if (full) return;
    pendingFocus.current = { type: 'row-type', key: onAdd() };
  }

  function remove(index: number, key: number) {
    pendingFocus.current = { type: 'row-remove', index };
    onRemove(key);
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="text-b5-medium text-strong mb-3">소셜 링크</legend>
      {rows.length > 0 && (
        <ul className="flex flex-col gap-5">
          {rows.map((row, index) => (
            <LinkRow
              key={row.key}
              idBase={idBase}
              row={row}
              position={index + 1}
              error={errors[row.key]}
              onRemove={() => remove(index, row.key)}
              onChange={(change) => onChange(row.key, change)}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          id={linkAddId(idBase)}
          variant="outline"
          className="text-b5-medium px-3 py-1.5"
          disabled={full}
          onClick={add}
        >
          링크 추가
        </Button>
        {full && <p className="text-b5 text-muted">{MESSAGES.socialLimit}</p>}
      </div>
    </fieldset>
  );
}
