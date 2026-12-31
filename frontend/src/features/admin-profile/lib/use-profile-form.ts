import { useCallback, useMemo, useRef, useState } from 'react';
import type { SocialType } from '@/lib/social-link';
import type { AdminProfile } from './profile-api';
import {
  isSameLinks,
  toProfileForm,
  type ProfileFormErrors,
  type ProfileFormInput,
  type SocialLinkInput,
} from './profile-form';
import { SCALAR_FIELD_ORDER, type ScalarField } from './profile-field-order';

// 프로필 폼 값·오류 상태 (지시서 M4-08b 규약 4·9·13·14·16).
// 소셜 링크 줄은 번호가 바뀌어도 값·오류가 섞이지 않도록 안정된 key를 따로 붙여 둔다.

export type SocialRow = SocialLinkInput & { key: number };
type ScalarValues = Omit<ProfileFormInput, 'socialLinks'>;
type ScalarErrors = Partial<Record<ScalarField, string>>;

const NEW_LINK_TYPE: SocialType = 'github';

const linksOf = (rows: readonly SocialRow[]): SocialLinkInput[] =>
  rows.map(({ type, url }) => ({ type, url }));

const scalarsOf = (form: ProfileFormInput): ScalarValues =>
  Object.fromEntries(SCALAR_FIELD_ORDER.map((field) => [field, form[field]])) as ScalarValues;

/** record에서 key 하나를 뺀 복사본. */
function without<V>(record: Record<string, V>, key: string | number): Record<string, V> {
  const next = { ...record };
  delete next[key];
  return next;
}

export function useProfileForm(initial: AdminProfile | null) {
  // 처음 불러온 값으로 한 번만 채운다. 다시 불러온 값은 입력 중인 값을 덮어쓰지 않는다(규약 4).
  const [scalars, setScalars] = useState(() => scalarsOf(toProfileForm(initial)));
  const [rows, setRows] = useState<SocialRow[]>(() =>
    (initial?.socialLinks ?? []).map((link, index) => ({ ...link, key: index })),
  );
  const nextKey = useRef(initial?.socialLinks.length ?? 0);
  const [scalarErrors, setScalarErrors] = useState<ScalarErrors>({});
  // 줄 오류는 줄 번호가 아니라 줄의 key에 붙인다. 줄을 지워도 다른 줄로 번지지 않는다.
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});

  const form = useMemo<ProfileFormInput>(
    () => ({ ...scalars, socialLinks: linksOf(rows) }),
    [scalars, rows],
  );

  const takeKey = useCallback(() => nextKey.current++, []);

  const setField = useCallback((field: ScalarField, value: string) => {
    setScalars((current) => ({ ...current, [field]: value }));
    setScalarErrors((current) => without(current, field));
  }, []);

  const addRow = useCallback((): number => {
    const key = takeKey();
    setRows((current) => [...current, { type: NEW_LINK_TYPE, url: '', key }]);
    return key;
  }, [takeKey]);

  const removeRow = useCallback((key: number) => {
    setRows((current) => current.filter((row) => row.key !== key));
    setRowErrors((current) => without(current, key));
  }, []);

  const changeRow = useCallback((key: number, change: Partial<SocialLinkInput>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
    if (change.url !== undefined) setRowErrors((current) => without(current, key));
  }, []);

  /** 검사 오류를 필드·줄 아래에 보인다. 줄 번호(0부터)는 지금 줄의 key로 옮긴다. */
  const showErrors = useCallback(
    (errors: ProfileFormErrors) => {
      const { socialLinks = {}, ...scalarPart } = errors;
      setScalarErrors(scalarPart);
      setRowErrors(
        Object.fromEntries(
          Object.entries(socialLinks).map(([index, message]) => [
            rows[Number(index)]!.key,
            message,
          ]),
        ),
      );
    },
    [rows],
  );

  /**
   * 저장 응답을 반영한다(규약 16). 저장을 시작한 뒤 고친 필드는 그대로 두고, 고치지 않은 필드만 응답 값으로 맞춘다.
   * 소셜 링크는 목록 전체가 한 필드다. submitted는 저장을 시작할 때의 폼 값이다.
   */
  const applySaved = useCallback(
    (saved: AdminProfile, submitted: ProfileFormInput) => {
      const response = toProfileForm(saved);
      const started = scalarsOf(submitted);
      setScalars((current) => {
        const next = { ...current };
        for (const field of Object.keys(current) as ScalarField[]) {
          if (current[field] === started[field]) next[field] = response[field];
        }
        return next;
      });
      setRows((current) => {
        const untouched = isSameLinks(linksOf(current), submitted.socialLinks);
        const same = isSameLinks(linksOf(current), response.socialLinks);
        if (!untouched || same) return current;
        return response.socialLinks.map((link) => ({ ...link, key: takeKey() }));
      });
    },
    [takeKey],
  );

  return {
    form,
    rows,
    errors: scalarErrors,
    rowErrors,
    setField,
    addRow,
    removeRow,
    changeRow,
    showErrors,
    applySaved,
  };
}
