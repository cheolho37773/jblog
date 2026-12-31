import { useEffect, useRef, type ChangeEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { FormField } from '@/components/admin/FormField';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { ADMIN_INPUT_CLASS } from '@/components/admin/ui/input-class';
import { describeSocialLink, SOCIAL_TYPES, type SocialType } from '@/lib/social-link';
import { linkAddId, linkRemoveId, linkTypeId, linkUrlId } from '../lib/profile-field-order';
import { SOCIAL_LINK_MAX_COUNT, type SocialLinkInput } from '../lib/profile-form';
import { MESSAGES } from '../lib/profile-messages';
import type { SocialRow } from '../lib/use-profile-form';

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
    // 카드 안쪽 폭 480 미만: 종류·삭제가 윗줄, 주소가 아랫줄. 480 이상: 종류 150 · 주소 · 삭제 한 줄.
    // 읽는 순서(DOM)는 어느 쪽이든 종류 → 주소 → 삭제이고 칸 위치만 CSS로 옮긴다.
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-3 @min-[480px]:grid-cols-[150px_minmax(0,1fr)_auto]">
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={linkTypeId(idBase, row.key)} className="text-b5-medium text-strong">
          <span className="sr-only">{`${position}번째 링크`}</span> <span>종류</span>
        </label>
        <select
          id={linkTypeId(idBase, row.key)}
          value={row.type}
          className={ADMIN_INPUT_CLASS}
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
      </div>
      <FormField
        id={linkUrlId(idBase, row.key)}
        label="주소"
        labelPrefix={`${position}번째 링크 `}
        className="col-span-2 row-start-2 min-w-0 @min-[480px]:col-span-1 @min-[480px]:col-start-2 @min-[480px]:row-start-1"
        value={row.url}
        error={error}
        onChange={(url) => onChange({ url })}
      />
      {/* mt-7: 라벨 한 줄(20)과 간격(8)만큼 내려 입력칸과 같은 높이에 맞춘다. 오류 문구가 생겨도 버튼은 입력칸 옆에 남는다. */}
      <AdminIconButton
        id={linkRemoveId(idBase, row.key)}
        label={`${position}번째 링크 삭제`}
        icon={Trash2}
        className="col-start-2 row-start-1 mt-7 @min-[480px]:col-start-3"
        onClick={onRemove}
      />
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
    <PanelCard title="소셜 링크">
      <fieldset className="@container flex min-w-0 flex-col gap-4">
        <legend className="sr-only">소셜 링크</legend>
        {rows.length > 0 && (
          <ul className="flex flex-col gap-4">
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
          <AdminButton id={linkAddId(idBase)} icon={Plus} disabled={full} onClick={add}>
            링크 추가
          </AdminButton>
          {full && <p className="text-b5 text-muted">{MESSAGES.socialLimit}</p>}
        </div>
      </fieldset>
    </PanelCard>
  );
}
