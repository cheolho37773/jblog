import {
  checkDocumentFile,
  checkImageFile,
  DOCUMENT_UPLOAD_MIME_TYPE,
  IMAGE_UPLOAD_MIME_TYPES,
  type MediaKind,
} from '@/lib/media/media-api';
import {
  documentPrecheckMessage,
  documentUploadErrorMessage,
  precheckMessage,
  uploadErrorMessage,
} from '@/lib/media/media-messages';

/** 올리기 전 검사. 통과하면 undefined, 걸리면 이유 문구를 돌려준다. */
export type PrecheckReason = (file: File) => string | undefined;

type UploadKindRules = {
  /** 파일 고르기 창이 보여 줄 형식 */
  accept: string;
  precheck: PrecheckReason;
  /** 올리기 실패의 이유 문구. 401(로그인으로 보내는 중)이면 null */
  failureMessage: (error: unknown) => string | null;
  /** 올리기 버튼 이름 */
  buttonLabel: string;
};

/** 보고 있는 탭의 종류가 올릴 파일의 종류를 정한다. 형식·크기 문구는 이미지 선택 창·이력서 올리기와 같다. */
export const UPLOAD_KIND_RULES: Record<MediaKind, UploadKindRules> = {
  image: {
    accept: IMAGE_UPLOAD_MIME_TYPES.join(','),
    precheck: (file) => {
      const result = checkImageFile(file);
      return result === 'ok' ? undefined : precheckMessage(result);
    },
    failureMessage: uploadErrorMessage,
    buttonLabel: '이미지 올리기',
  },
  document: {
    accept: DOCUMENT_UPLOAD_MIME_TYPE,
    precheck: (file) => {
      const result = checkDocumentFile(file);
      return result === 'ok' ? undefined : documentPrecheckMessage(result);
    },
    failureMessage: documentUploadErrorMessage,
    buttonLabel: 'PDF 올리기',
  },
};
