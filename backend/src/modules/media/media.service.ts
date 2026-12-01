import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ADMIN_DEFAULT_PAGE_SIZE } from '../../common/dto/admin-page-query.dto';
import type { Media, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { hasItemsOnPage, type PageRequest, skipOf } from '../posts/pagination';
import type {
  MediaDto,
  MediaKindRequest,
  MediaListQueryDto,
  MediaListResponseDto,
  MediaUsageDto,
} from './dto/media.dto';
import { mediaInUse, mediaInvalid, mediaNotFound } from './media-errors';
import { detectAllowedMimeType, type UploadedFile } from './media-file-inspector';
import { convertToWebp, readImageSize } from './media-image-processor';
import { STORAGE_SERVICE, type StorageService } from './storage.service';

const WEBP_MIME_TYPE = 'image/webp';
const GIF_MIME_TYPE = 'image/gif';
const PDF_MIME_TYPE = 'application/pdf';
const DOCUMENT_FOLDER = 'docs';
const FALLBACK_FILE_NAME = 'upload';
// 목록: 최신순, 같은 시각이면 id 순으로 항상 같은 순서를 보장한다.
const MEDIA_LIST_ORDER = [
  { createdAt: 'desc' },
  { id: 'asc' },
] as const satisfies Prisma.MediaOrderByWithRelationInput[];

// 저장할 파일과 Media 행에 적을 값. 변환·검증이 끝난 결과다.
interface PreparedMedia {
  kind: Media['kind'];
  relativePath: string;
  mimeType: string;
  buffer: Buffer;
  width: number | null;
  height: number | null;
}

// 연·월 폴더는 서버 시간대와 관계없이 UTC 기준이다.
function datedFolder(now: Date): string {
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${now.getUTCFullYear()}/${month}`;
}

// busboy는 파일 이름을 latin1로 읽는다. 브라우저가 보낸 UTF-8 바이트로 되돌려야 한글 이름이 깨지지 않는다.
// 경로 구분자는 이름에 남기지 않는다.
function cleanOriginalName(rawName: string): string {
  const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
  const baseName = decoded.split(/[\\/]/).pop() ?? '';
  return baseName === '' ? FALLBACK_FILE_NAME : baseName;
}

function toMediaDto(media: Media, publicUrl: string): MediaDto {
  return {
    id: media.id,
    kind: media.kind,
    url: publicUrl,
    originalName: media.originalName,
    mimeType: media.mimeType,
    sizeBytes: media.sizeBytes,
    width: media.width,
    height: media.height,
    createdAt: media.createdAt.toISOString(),
  };
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  async upload(file: UploadedFile | undefined, kind: MediaKindRequest): Promise<MediaDto> {
    if (file === undefined) throw mediaInvalid('file is required');
    const detectedMime = await detectAllowedMimeType(file, kind);
    const prepared = await prepareMedia(file.buffer, detectedMime, kind);
    const media = await this.storeAndRecord(prepared, cleanOriginalName(file.originalname));
    return toMediaDto(media, this.storage.publicUrl(media.path));
  }

  async list(query: MediaListQueryDto): Promise<MediaListResponseDto> {
    const pageRequest: PageRequest = {
      page: query.page ?? 1,
      size: query.size ?? ADMIN_DEFAULT_PAGE_SIZE,
    };
    const where: Prisma.MediaWhereInput =
      query.kind === undefined ? {} : { kind: query.kind === 'image' ? 'IMAGE' : 'DOCUMENT' };
    const totalItems = await this.prisma.media.count({ where });
    const rows = hasItemsOnPage(totalItems, pageRequest)
      ? await this.prisma.media.findMany({
          where,
          include: { _count: { select: { usages: true } } },
          orderBy: MEDIA_LIST_ORDER,
          skip: skipOf(pageRequest),
          take: pageRequest.size,
        })
      : [];
    return {
      items: rows.map(({ _count, ...media }) => ({
        ...toMediaDto(media, this.storage.publicUrl(media.path)),
        usageCount: _count.usages,
      })),
      page: pageRequest.page,
      size: pageRequest.size,
      totalItems,
      totalPages: Math.ceil(totalItems / pageRequest.size),
    };
  }

  // 행을 FOR UPDATE로 잠근 채 사용처를 확인한다. 같은 Media를 사용처로 기록하는 저장(FOR KEY SHARE)과 직렬화된다.
  async remove(id: string): Promise<void> {
    const path = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ path: string }>>`
        SELECT path FROM media WHERE id = ${id}::uuid FOR UPDATE`;
      const row = locked[0];
      if (row === undefined) throw mediaNotFound();
      const usages = await tx.mediaUsage.findMany({
        where: { mediaId: id },
        select: { ownerType: true, ownerId: true },
        orderBy: [{ ownerType: 'asc' }, { ownerId: 'asc' }],
      });
      if (usages.length > 0) throw mediaInUse(usages as MediaUsageDto[]);
      await tx.media.delete({ where: { id } });
      return row.path;
    });
    await this.deleteFileQuietly(path);
  }

  // 파일을 먼저 저장하고 행을 만든다. 행 생성이 실패하면 방금 저장한 파일을 지워 고아 파일을 남기지 않는다.
  private async storeAndRecord(prepared: PreparedMedia, originalName: string): Promise<Media> {
    await this.storage.put(prepared.relativePath, prepared.buffer);
    try {
      return await this.prisma.media.create({
        data: {
          kind: prepared.kind,
          path: prepared.relativePath,
          originalName,
          mimeType: prepared.mimeType,
          sizeBytes: prepared.buffer.length,
          width: prepared.width,
          height: prepared.height,
        },
      });
    } catch (error) {
      await this.deleteFileQuietly(prepared.relativePath);
      throw error;
    }
  }

  // 행은 이미 지워졌으므로 파일 삭제 실패는 요청을 실패시키지 않고 로그만 남긴다(고아 파일).
  private async deleteFileQuietly(relativePath: string): Promise<void> {
    try {
      await this.storage.delete(relativePath);
    } catch (error) {
      this.logger.warn(
        `Failed to delete stored file ${relativePath}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}

async function prepareMedia(
  buffer: Buffer,
  detectedMime: string,
  kind: MediaKindRequest,
): Promise<PreparedMedia> {
  if (kind === 'document') {
    return {
      kind: 'DOCUMENT',
      relativePath: `${DOCUMENT_FOLDER}/${randomUUID()}.pdf`,
      mimeType: PDF_MIME_TYPE,
      buffer,
      width: null,
      height: null,
    };
  }
  const folder = datedFolder(new Date());
  // GIF는 움직임을 지키려고 원본 그대로 둔다(규약 3-a).
  if (detectedMime === GIF_MIME_TYPE) {
    const size = await readImageSize(buffer);
    return {
      kind: 'IMAGE',
      relativePath: `${folder}/${randomUUID()}.gif`,
      mimeType: GIF_MIME_TYPE,
      buffer,
      ...size,
    };
  }
  const webp = await convertToWebp(buffer);
  return {
    kind: 'IMAGE',
    relativePath: `${folder}/${randomUUID()}.webp`,
    mimeType: WEBP_MIME_TYPE,
    ...webp,
  };
}
