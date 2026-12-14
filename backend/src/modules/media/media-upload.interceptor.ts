import {
  BadRequestException,
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { mediaInvalid, mediaTooLarge } from './media-errors';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_FIELD_NAME = 'file';

// multer는 파일 하나만, 크기 한도를 넘으면 읽기를 멈추고 거절한다(파일 전체를 메모리에 올리지 않는다).
const MulterFileInterceptor = FileInterceptor(UPLOAD_FIELD_NAME, {
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

// multipart 파싱은 Nest가 제공하는 multer 인터셉터에 맡기고, 그 오류만 미디어 에러 코드로 바꾼다(규약 3).
@Injectable()
export class MediaUploadInterceptor implements NestInterceptor {
  private readonly multer = new MulterFileInterceptor();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.multer.intercept(context, next);
    } catch (error) {
      throw translateUploadError(error);
    }
  }
}

function translateUploadError(error: unknown): unknown {
  if (error instanceof PayloadTooLargeException) return mediaTooLarge();
  // 허용 밖 필드 이름·파일 개수 초과·깨진 multipart 본문
  if (error instanceof BadRequestException) return mediaInvalid(error.message);
  return error;
}
