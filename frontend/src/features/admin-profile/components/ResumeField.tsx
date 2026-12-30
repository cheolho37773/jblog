import { ExternalLink, FileText, Trash2, Upload } from 'lucide-react';
import { useId, useRef, type ChangeEvent } from 'react';
import { FormField } from '@/components/admin/FormField';
import { AdminButton } from '@/components/admin/ui/AdminButton';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';
import { PanelCard } from '@/components/admin/ui/PanelCard';
import { DOCUMENT_UPLOAD_MIME_TYPE } from '@/lib/media/media-api';
import { displayableMediaUrl } from '@/lib/media/media-url';
import { MESSAGES } from '../lib/profile-messages';
import { resumeFileName, resumeSourceLabel } from '../lib/resume-file';

const FILE_ICON_SIZE = 22;
const LINK_ICON_SIZE = 19;

// AdminIconLink는 새 탭으로 여는 외부 링크를 못 그려서, 같은 모양(터치 44)의 <a>를 여기서 직접 둔다.
const OPEN_LINK_CLASS =
  'text-muted rounded-admin-control hover:bg-admin-active hover:text-strong inline-flex size-11 shrink-0 items-center justify-center';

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

/** 열 수 있는 주소일 때만 보이는 파일 상자: 이름·출처, 열기·지우기. */
function ResumeBox({
  url,
  uploading,
  onClear,
}: {
  url: string;
  uploading: boolean;
  onClear: () => void;
}) {
  return (
    <div className="border-admin-line rounded-admin-control flex items-center gap-2 border py-2 pr-2 pl-3">
      <FileText aria-hidden="true" size={FILE_ICON_SIZE} className="text-muted shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-b5-medium text-strong wrap-anywhere">{resumeFileName(url)}</span>
        <span className="text-b5 text-muted">{resumeSourceLabel(url)}</span>
      </div>
      {/* 오른쪽 열이 좁은 1024에서도 짧은 파일 이름이 한 줄에 들어가게 두 버튼은 붙여 둔다 */}
      <div className="flex shrink-0">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="이력서 열기 (새 탭)"
          title="이력서 열기 (새 탭)"
          className={OPEN_LINK_CLASS}
        >
          <ExternalLink aria-hidden="true" size={LINK_ICON_SIZE} />
        </a>
        <AdminIconButton
          label="이력서 지우기"
          icon={Trash2}
          disabled={uploading}
          onClick={onClear}
        />
      </div>
    </div>
  );
}

/** 이력서 카드 (지시서 M4-U8b 규약 6): 파일 상자 → PDF 올리기 → 주소 입력. 올리는 중에는 이 카드를 잠근다. */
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
  const uploadButtonId = useId();
  const openUrl = displayableMediaUrl(value);

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const [file] = event.target.files ?? [];
    // 같은 파일을 다시 고를 수 있게 선택을 비운다. 파일은 이미 꺼냈다.
    event.target.value = '';
    if (file) onFile(file);
  }

  function clear() {
    onChange('');
    // 지우기 버튼이 상자와 함께 사라지므로 포커스를 옆 동작으로 옮긴다. 저장 중이면 올리기가 꺼져 있어 입력칸으로 보낸다.
    document.getElementById(saving ? id : uploadButtonId)?.focus();
  }

  return (
    <PanelCard title="이력서">
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="sr-only">이력서</legend>
        {openUrl && <ResumeBox url={openUrl} uploading={uploading} onClear={clear} />}
        <AdminButton
          id={uploadButtonId}
          icon={Upload}
          className="w-full"
          disabled={uploading || saving}
          onClick={() => fileInput.current?.click()}
        >
          {uploading ? '올리는 중…' : 'PDF 올리기'}
        </AdminButton>
        <FormField
          id={id}
          label="이력서 URL"
          value={value}
          error={error}
          help={MESSAGES.resumeHelp}
          disabled={uploading}
          onChange={onChange}
        />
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
    </PanelCard>
  );
}
