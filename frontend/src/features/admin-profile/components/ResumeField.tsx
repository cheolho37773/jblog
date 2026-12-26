import { useRef, type ChangeEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { DOCUMENT_UPLOAD_MIME_TYPE } from '@/lib/media/media-api';
import { displayableMediaUrl } from '@/lib/media/media-url';
import { MESSAGES } from '../lib/profile-messages';
import { FormField } from '@/components/admin/FormField';

const BUTTON_CLASS = 'text-b5-medium px-3 py-1.5';

type ResumeFieldProps = {
  id: string;
  value: string;
  error?: string;
  uploading: boolean;
  /** 프로필 저장 중에는 PDF를 올리지 않는다(저장 값과 올린 값이 엇갈리지 않게). */
  saving: boolean;
  onChange: (value: string) => void;
  onFile: (file: File) => void;
};

/** 이력서 주소 입력·PDF 올리기·열기 링크 (지시서 M4-08b 규약 11·12). 올리는 중에는 이 칸을 잠근다. */
export function ResumeField({
  id,
  value,
  error,
  uploading,
  saving,
  onChange,
  onFile,
}: ResumeFieldProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const openUrl = displayableMediaUrl(value);

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const [file] = event.target.files ?? [];
    // 같은 파일을 다시 고를 수 있게 선택을 비운다. 파일은 이미 꺼냈다.
    event.target.value = '';
    if (file) onFile(file);
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="text-b5-medium text-strong mb-3">이력서</legend>
      <FormField
        id={id}
        label="이력서 URL"
        value={value}
        error={error}
        help={MESSAGES.resumeHelp}
        disabled={uploading}
        onChange={onChange}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          className={BUTTON_CLASS}
          disabled={uploading || saving}
          onClick={() => fileInput.current?.click()}
        >
          {uploading ? '올리는 중…' : 'PDF 올리기'}
        </Button>
        <Button
          variant="outline"
          className={BUTTON_CLASS}
          disabled={uploading || value === ''}
          onClick={() => onChange('')}
        >
          이력서 지우기
        </Button>
        {openUrl && (
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-b5-medium text-primary-text underline"
          >
            이력서 열기<span className="sr-only"> (새 탭)</span>
          </a>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept={DOCUMENT_UPLOAD_MIME_TYPE}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFile}
      />
    </fieldset>
  );
}
