'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useUnloadWarning } from '@/components/admin/use-unload-warning';
import type { MediaKind } from '@/lib/media/media-api';
import { useDocumentUploader } from '@/lib/media/use-document-uploader';
import { useImageUploader } from '@/lib/media/use-image-uploader';
import { UPLOAD_KIND_RULES } from './upload-kinds';

export const BUSY_NOTICE = '올리는 중입니다. 끝난 뒤 다시 올려 주세요.';

export type UploadFailure = { name: string; reason: string };
type Progress = { total: number; position: number };

type UseMediaUploadsOptions = {
  /** 성공이 1개 이상으로 끝났을 때(화면에 남아 있을 때만). 그 시점의 최신 화면 조건을 쓰도록 호출 쪽 최신 함수가 불린다. */
  onUploaded: (kind: MediaKind) => void;
};

/**
 * 관리자 미디어 올리기 (지시서 M4-U8a 규약 5~11). 여러 파일을 고른 순서대로 하나씩 올리고,
 * 한 파일이 실패해도 나머지는 계속한다. 종류는 올리기를 시작할 때 정해 끝까지 쓴다(그동안 탭이 바뀌어도 낡은 조건을 읽지 않는다).
 */
export function useMediaUploads({ onUploaded }: UseMediaUploadsOptions) {
  const uploadImage = useImageUploader();
  const uploadDocument = useDocumentUploader();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [failures, setFailures] = useState<UploadFailure[]>([]);
  const [busyNotice, setBusyNotice] = useState(false);

  // state는 다음 렌더에야 바뀌므로, 같은 틱의 두 번째 호출을 막으려면 동기로 읽는 표시가 따로 필요하다.
  const runningRef = useRef(false);
  const mountedRef = useRef(false);
  const onUploadedRef = useRef(onUploaded);
  useEffect(() => {
    onUploadedRef.current = onUploaded;
  });
  // 화면을 떠나면 남은 파일을 보내지 않는다. 개발 모드의 효과 재실행에 대비해 시작할 때 다시 켠다.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useUnloadWarning(progress !== null);

  const start = useCallback(
    (files: File[], kind: MediaKind) => {
      if (files.length === 0) return;
      if (runningRef.current) {
        setBusyNotice(true);
        return;
      }
      runningRef.current = true;
      setBusyNotice(false);
      setFailures([]);
      setUploadedCount(0);
      const upload = kind === 'image' ? uploadImage : uploadDocument;
      void (async () => {
        const result = await uploadInOrder({
          files,
          kind,
          upload,
          shouldContinue: () => mountedRef.current,
          onPosition: (position) => setProgress({ total: files.length, position }),
        });
        runningRef.current = false;
        if (!mountedRef.current) return;
        setProgress(null);
        setBusyNotice(false);
        // 401이면 로그인으로 보내는 중이다: 성공·실패 안내도 주소 이동도 하지 않는다.
        if (result.signedOut) return;
        setFailures(result.failures);
        setUploadedCount(result.uploaded);
        if (result.uploaded > 0) onUploadedRef.current(kind);
      })();
    },
    [uploadImage, uploadDocument],
  );

  return {
    start,
    isUploading: progress !== null,
    progress,
    uploadedCount,
    failures,
    busyNotice,
    dismissFailures: () => setFailures([]),
  };
}

type UploadPlan = {
  files: File[];
  kind: MediaKind;
  upload: (file: File) => Promise<unknown>;
  shouldContinue: () => boolean;
  onPosition: (position: number) => void;
};

/** 파일을 한 번에 하나씩 올린다. 검사에 걸린 파일은 요청 없이 실패로 적는다. 401이면 남은 파일을 보내지 않고 멈춘다. */
async function uploadInOrder(
  plan: UploadPlan,
): Promise<{ uploaded: number; failures: UploadFailure[]; signedOut: boolean }> {
  const { files, kind, upload, shouldContinue, onPosition } = plan;
  const rules = UPLOAD_KIND_RULES[kind];
  const failures: UploadFailure[] = [];
  let uploaded = 0;
  for (const [index, file] of files.entries()) {
    if (!shouldContinue()) break;
    const rejected = rules.precheck(file);
    if (rejected !== undefined) {
      failures.push({ name: file.name, reason: rejected });
      continue;
    }
    onPosition(index + 1);
    try {
      await upload(file);
      uploaded += 1;
    } catch (error) {
      const reason = rules.failureMessage(error);
      if (reason === null) return { uploaded, failures, signedOut: true };
      failures.push({ name: file.name, reason });
    }
  }
  return { uploaded, failures, signedOut: false };
}
