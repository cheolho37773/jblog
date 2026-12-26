import { useCallback, useState, type RefObject } from 'react';
import { checkDocumentFile } from '@/lib/media/media-api';
import { documentPrecheckMessage, documentUploadErrorMessage } from '@/lib/media/media-messages';
import { useDocumentUploader } from '@/lib/media/use-document-uploader';
import { MESSAGES } from './profile-messages';
import type { NoticeControls } from '@/components/admin/use-notice';

interface ResumeUploadOptions {
  notify: NoticeControls;
  mounted: RefObject<boolean>;
  /** 올리기에 성공하면 업로드한 파일의 주소로 부른다(화면이 아직 열려 있을 때만). */
  onUploaded: (url: string) => void;
}

/** 이력서 PDF 올리기 (지시서 M4-08b 규약 12·18). 올리기 전에 형식·크기를 보고, 늦은 응답은 화면을 떠난 뒤 상태를 바꾸지 않는다. */
export function useResumeUpload({ notify, mounted, onUploaded }: ResumeUploadOptions) {
  const uploadDocument = useDocumentUploader();
  const [uploading, setUploading] = useState(false);

  const upload = useCallback(
    async (file: File) => {
      notify.clear();
      const check = checkDocumentFile(file);
      if (check !== 'ok') {
        notify.alert(documentPrecheckMessage(check));
        return;
      }
      setUploading(true);
      try {
        const media = await uploadDocument(file);
        if (!mounted.current) return;
        onUploaded(media.url);
        notify.status(MESSAGES.pdfUploaded);
      } catch (error) {
        const message = documentUploadErrorMessage(error);
        if (mounted.current && message) notify.alert(message);
      } finally {
        if (mounted.current) setUploading(false);
      }
    },
    [uploadDocument, notify, mounted, onUploaded],
  );

  return { uploading, upload };
}
