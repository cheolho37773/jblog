'use client';

import { X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { ADMIN_INPUT_CLASS } from '@/components/admin/ui/input-class';
import { LABEL_CLASS } from './panel-fields';

// 태그 입력 (지시서 M3-11 규약 10): 이름을 쓰고 Enter·쉼표로 추가, 같은 이름은 한 번만, 칩의 버튼으로 삭제.
const TAG_SEPARATOR = ',';

function splitTags(text: string): string[] {
  return text
    .split(TAG_SEPARATOR)
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
}

function withTags(current: string[], added: string[]): string[] {
  const next = [...current];
  for (const tag of added) if (!next.includes(tag)) next.push(tag);
  return next;
}

export function TagInput({
  tags,
  onChange,
  label,
  locked = false,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  label: string;
  /** 발행·폐기 요청 중이면 true(판정 8). */
  locked?: boolean;
}) {
  const inputId = useId();
  const [text, setText] = useState('');

  function commit(raw: string) {
    const added = splitTags(raw);
    if (added.length > 0) onChange(withTags(tags, added));
    setText('');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 한글 조합 중의 Enter는 글자를 확정하는 키라 태그로 넣지 않는다.
    if (event.nativeEvent.isComposing) return;
    if (event.key !== 'Enter' && event.key !== TAG_SEPARATOR) return;
    event.preventDefault();
    commit(text);
  }

  function handleChange(value: string) {
    // 붙여넣기처럼 쉼표가 섞여 들어오면 마지막 조각만 입력 중인 글자로 남긴다.
    if (!value.includes(TAG_SEPARATOR)) {
      setText(value);
      return;
    }
    const pieces = value.split(TAG_SEPARATOR);
    commit(pieces.slice(0, -1).join(TAG_SEPARATOR));
    setText(pieces.at(-1) ?? '');
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className={LABEL_CLASS}>
        {label}
      </label>
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="추가한 태그">
          {tags.map((tag) => (
            <li
              key={tag}
              className="bg-primary-soft text-primary-text text-b5-medium flex h-10 max-w-full items-center rounded-full pl-3"
            >
              <span className="truncate">{tag}</span>
              <button
                type="button"
                aria-label={`${tag} 태그 삭제`}
                disabled={locked}
                onClick={() => onChange(tags.filter((item) => item !== tag))}
                // 터치 영역 44: 보이는 크기는 칩 높이(40)이고 누르는 영역만 after로 넓힌다.
                className="hover:text-strong relative flex size-10 shrink-0 items-center justify-center rounded-full after:absolute after:-inset-0.5 after:content-[''] disabled:cursor-not-allowed"
              >
                <X aria-hidden="true" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id={inputId}
        type="text"
        value={text}
        readOnly={locked}
        placeholder="이름 입력 후 Enter"
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => commit(text)}
        className={ADMIN_INPUT_CLASS}
      />
    </div>
  );
}
