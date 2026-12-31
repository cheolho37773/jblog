import { X } from 'lucide-react';
import { AdminIconButton } from '@/components/admin/ui/AdminIconButton';
import { BUSY_NOTICE, type UploadFailure } from '../lib/use-media-uploads';

type UploadStatusProps = {
  progress: { total: number; position: number } | null;
  uploadedCount: number;
  busyNotice: boolean;
};

function progressText({ progress, uploadedCount }: UploadStatusProps): string {
  if (progress) return `${progress.total}개 중 ${progress.position}번째 파일을 올리는 중…`;
  return uploadedCount > 0 ? `${uploadedCount}개를 올렸습니다.` : '';
}

/**
 * 올리기 진행·결과 안내. 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다.
 * "올리는 중입니다" 안내는 진행 문구와 따로 둔다(진행 문구가 바뀌어도 이 안내가 같이 읽히지 않도록).
 */
export function UploadStatus(props: UploadStatusProps) {
  return (
    <>
      <p aria-live="polite" className="text-b5 text-muted empty:hidden">
        {progressText(props)}
      </p>
      <p aria-live="polite" className="text-b5 text-muted empty:hidden">
        {props.busyNotice ? BUSY_NOTICE : ''}
      </p>
    </>
  );
}

/** 올리지 못한 파일 목록. 다음 올리기를 시작하거나 닫기를 누르면 사라진다. */
export function UploadFailures({
  failures,
  onDismiss,
}: {
  failures: UploadFailure[];
  onDismiss: () => void;
}) {
  if (failures.length === 0) return null;
  return (
    <div role="alert" className="text-b5 text-danger flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-b5-medium">{`올리지 못한 파일 ${failures.length}개`}</p>
        <ul className="list-disc pl-5">
          {failures.map((failure, index) => (
            <li key={`${index}-${failure.name}`} className="wrap-anywhere">
              {`${failure.name}: ${failure.reason}`}
            </li>
          ))}
        </ul>
      </div>
      <AdminIconButton label="안내 닫기" icon={X} onClick={onDismiss} />
    </div>
  );
}
