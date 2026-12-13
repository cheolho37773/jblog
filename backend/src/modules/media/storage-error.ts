// 저장소 오류를 로그에 남길 때 쓰는 요약. 오류 원문(message)은 담지 않는다:
// S3 SDK 오류 원문에는 접근 키 ID·서명 같은 값이 섞일 수 있다(개요 §6-b, MD1-05).
export interface StorageErrorSummary {
  errorName: string;
  httpStatus?: number;
}

const UNKNOWN_ERROR_NAME = 'UnknownError';

interface SdkErrorMetadata {
  $metadata?: { httpStatusCode?: unknown };
}

export function summarizeStorageError(error: unknown): StorageErrorSummary {
  if (!(error instanceof Error)) return { errorName: UNKNOWN_ERROR_NAME };
  const httpStatus = (error as SdkErrorMetadata).$metadata?.httpStatusCode;
  if (typeof httpStatus !== 'number') return { errorName: error.name };
  return { errorName: error.name, httpStatus };
}
