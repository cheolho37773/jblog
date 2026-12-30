'use client';

import { Upload } from 'lucide-react';
import { useRef } from 'react';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import type { MediaKind } from '@/lib/media/media-api';
import { UPLOAD_KIND_RULES } from '../lib/upload-kinds';

type MediaUploadButtonProps = {
  kind: MediaKind;
  isUploading: boolean;
  onFiles: (files: File[]) => void;
};

/**
 * 올리기 주 버튼과 숨긴 파일 입력. 고르기와 끌어 놓기는 같은 onFiles로 들어간다.
 * 올리는 동안은 disabled가 아니라 aria-disabled로 두어 키보드 포커스를 잃지 않게 한다.
 */
export function MediaUploadButton({ kind, isUploading, onFiles }: MediaUploadButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const rules = UPLOAD_KIND_RULES[kind];

  return (
    <>
      <AdminButton
        variant="primary"
        icon={Upload}
        aria-disabled={isUploading}
        className="shrink-0 aria-disabled:opacity-50"
        onClick={() => {
          if (!isUploading) inputRef.current?.click();
        }}
      >
        {rules.buttonLabel}
      </AdminButton>
      <input
        ref={inputRef}
        type="file"
        accept={rules.accept}
        multiple
        hidden
        tabIndex={-1}
        onChange={(event) => {
          // value를 비우면 FileList도 비므로 먼저 배열로 복사한다.
          const files = Array.from(event.target.files ?? []);
          // 같은 파일을 다시 고를 수 있게 비운다.
          event.target.value = '';
          onFiles(files);
        }}
      />
    </>
  );
}
