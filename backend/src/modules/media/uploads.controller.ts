import { Controller, Get, Head, Inject, Logger, Param, Res, StreamableFile } from '@nestjs/common';
import {
  ApiExcludeEndpoint,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../common/auth/auth-method.decorators';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { ErrorResponseDto } from '../../common/errors/error-response.dto';
import { mediaNotFound, mediaStorageUnavailable } from './media-errors';
import { summarizeStorageError } from './storage-error';
import { STORAGE_SERVICE, type StorageService, type StoredObject } from './storage.service';

// 업로드 키 형식(media.service.ts가 만드는 경로). 이 밖의 요청은 저장소를 부르지 않고 404로 끝낸다.
// '..'·백슬래시·인코딩된 변형은 모두 이 형식에 맞지 않아 여기서 걸러진다.
const MEDIA_PATH_PATTERN =
  /^(?:\d{4}\/\d{2}\/[0-9a-f-]{36}\.(?:webp|gif)|docs\/[0-9a-f-]{36}\.pdf)$/;
const KEY_SEGMENT_SEPARATOR = '/';

const CONTENT_TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};
// 키 형식 검사를 통과하면 항상 표에 있다. 타입을 만족시키는 안전한 기본값이다.
const FALLBACK_CONTENT_TYPE = 'application/octet-stream';
const DOCUMENT_EXTENSION = 'pdf';

// 파일 이름이 UUID라 내용이 바뀌지 않는다. 1년 캐시(백엔드 §5.7).
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

// GET·HEAD /uploads/{key} (백엔드 §5.5). 전역 prefix(/api) 밖에 둔다(bootstrap.ts 참고).
// 운영은 Ingress가 /uploads를 backend로 보내고(개요 §6-a), 이 라우트가 저장소 종류(local·S3)와 관계없이
// 같은 URL로 파일을 내려 준다(D7). 그래서 본문에 박힌 업로드 URL이 저장소를 바꿔도 깨지지 않는다.
// 인증 없이 누구나 읽는다(@Public).
@ApiTags('uploads')
@Controller('uploads')
@Public()
export class UploadsController {
  private readonly logger = new Logger(UploadsController.name);

  constructor(@Inject(STORAGE_SERVICE) private readonly storage: StorageService) {}

  // Express 5의 와일드카드({*key}, 없어도 매칭 — 폴더 목록 요청도 같은 404 형식으로 받는다)는 경로 조각 배열로 들어온다. 다시 '/'로 이어 하나의 키로 검사한다.
  @Get('{*key}')
  @ApiOperation({ summary: '업로드 파일 내려받기 (공개, 스트리밍)' })
  @ApiParam({ name: 'key', description: '예: 2026/12/{uuid}.webp, docs/{uuid}.pdf' })
  @ApiOkResponse({
    description: '파일 본문(webp·gif·pdf)',
    content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiNotFoundResponse({ description: ERROR_CODES.MEDIA_NOT_FOUND, type: ErrorResponseDto })
  @ApiServiceUnavailableResponse({
    description: ERROR_CODES.MEDIA_STORAGE_UNAVAILABLE,
    type: ErrorResponseDto,
  })
  async download(
    @Param('key') keyParts: string[] | string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const { stream } = await this.open(keyParts, response);
    return new StreamableFile(stream);
  }

  // HEAD는 같은 헤더에 본문이 없다. 열어 둔 스트림은 읽지 않고 닫는다.
  @Head('{*key}')
  @ApiExcludeEndpoint()
  async head(
    @Param('key') keyParts: string[] | string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const { stream } = await this.open(keyParts, response);
    stream.destroy();
  }

  private async open(
    keyParts: string[] | string | undefined,
    response: Response,
  ): Promise<StoredObject> {
    const key = toKey(keyParts);
    if (!MEDIA_PATH_PATTERN.test(key)) throw mediaNotFound();

    const object = await this.read(key);
    if (object === null) throw mediaNotFound();

    this.applyHeaders(response, key, object.size);
    // Codex MD1-04 r1: 열기 실패는 위 read()에서 404/503으로 이미 돌려줬다.
    // 연결 종료는 전송이 시작된 뒤 스트림이 깨질 때만 쓴다(보낸 헤더를 되돌릴 수 없다).
    object.stream.on('error', (error) => {
      this.logger.error({ key, ...summarizeStorageError(error) }, 'Media file stream failed');
      response.destroy();
    });
    return object;
  }

  // 없음(null)이 아닌 저장소 실패는 503으로 바꾼다. 원인은 로그에만 남긴다.
  private async read(key: string): Promise<StoredObject | null> {
    try {
      return await this.storage.get(key);
    } catch (error) {
      this.logger.error({ key, ...summarizeStorageError(error) }, 'Failed to read media file');
      throw mediaStorageUnavailable();
    }
  }

  private applyHeaders(response: Response, key: string, size: number): void {
    const extension = key.slice(key.lastIndexOf('.') + 1);
    response.setHeader(
      'Content-Type',
      CONTENT_TYPE_BY_EXTENSION[extension] ?? FALLBACK_CONTENT_TYPE,
    );
    response.setHeader('Content-Length', size);
    response.setHeader('Cache-Control', IMMUTABLE_CACHE_CONTROL);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    // PDF는 브라우저에서 바로 열지 않고 내려받게 한다(M3-08 규약 7).
    if (extension === DOCUMENT_EXTENSION) response.setHeader('Content-Disposition', 'attachment');
  }
}

function toKey(keyParts: string[] | string | undefined): string {
  if (keyParts === undefined) return '';
  return Array.isArray(keyParts) ? keyParts.join(KEY_SEGMENT_SEPARATOR) : keyParts;
}
