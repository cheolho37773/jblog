import type { MediaKindRequest } from './dto/media.dto';
import { mediaInvalid } from './media-errors';

const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
const PDF_MIME_TYPE = 'application/pdf';
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

const ALLOWED_MIME_TYPES: Record<MediaKindRequest, readonly string[]> = {
  image: IMAGE_MIME_TYPES,
  document: [PDF_MIME_TYPE],
};

export interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  /** 요청이 선언한 MIME(Content-Type). 신뢰하지 않고 내용과 대조만 한다. */
  mimetype: string;
}

// file-type 22는 ESM 전용이다. 이 백엔드는 CommonJS로 빌드되므로 require 대신 동적 import로 불러오고,
// 한 번만 읽도록 약속(Promise)을 보관한다.
let fileTypeModule: Promise<typeof import('file-type')> | undefined;
function loadFileType(): Promise<typeof import('file-type')> {
  fileTypeModule ??= import('file-type');
  return fileTypeModule;
}

// 종류 판정은 내용(매직바이트)으로만 한다. 선언 MIME은 허용 목록 안이고 내용과 같을 때만 받는다(규약 3).
export async function detectAllowedMimeType(
  file: UploadedFile,
  kind: MediaKindRequest,
): Promise<string> {
  const { fileTypeFromBuffer } = await loadFileType();
  const detected = (await fileTypeFromBuffer(file.buffer))?.mime;
  if (detected === undefined || !ALLOWED_MIME_TYPES[kind].includes(detected)) {
    throw mediaInvalid('File content is not an allowed type for this kind');
  }
  if (file.mimetype !== detected) {
    throw mediaInvalid('Declared MIME type does not match file content');
  }
  return detected;
}
