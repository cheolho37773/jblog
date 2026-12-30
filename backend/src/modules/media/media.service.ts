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
import { mediaInUse, mediaInvalid, mediaNotFound, mediaStorageUnavailable } from './media-errors';
import { detectAllowedMimeType, type UploadedFile } from './media-file-inspector';
import { convertToWebp, readImageSize } from './media-image-processor';
import { summarizeStorageError } from './storage-error';
import { STORAGE_SERVICE, type StorageService } from './storage.service';

const WEBP_MIME_TYPE = 'image/webp';
const GIF_MIME_TYPE = 'image/gif';
const PDF_MIME_TYPE = 'application/pdf';
const DOCUMENT_FOLDER = 'docs';
const FALLBACK_FILE_NAME = 'upload';

// 파일 삭제가 실패해 고아 객체가 남은 상황. 로그의 action 필드로 어느 경로였는지 구분한다.
// compensate: 행 생성 실패 뒤 방금 저장한 파일을 지우는 보상 삭제, delete: 행 삭제 뒤의 일반 삭제.
type OrphanCause = 'compensate' | 'delete';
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
    const where: Prisma.MediaWhereInput = {};
    if (query.kind !== undefined) where.kind = query.kind === 'image' ? 'IMAGE' : 'DOCUMENT';
    // 사용처 수(usageCount)와 같은 기준: MediaUsage 행이 없는 미디어
    if (query.unused === true) where.usages = { none: {} };
    const nameFilter = originalNameFilter(query.q);
    if (nameFilter !== undefined) where.OR = nameFilter;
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
      const usages = await findAllUsages(tx, id, row.path);
      if (usages.length > 0) throw mediaInUse(usages);
      await tx.media.delete({ where: { id } });
      return row.path;
    });
    await this.deleteFileQuietly(path, 'delete');
  }

  // 파일을 먼저 저장하고 행을 만든다. 행 생성이 실패하면 방금 저장한 파일을 지워 고아 파일을 남기지 않는다.
  private async storeAndRecord(prepared: PreparedMedia, originalName: string): Promise<Media> {
    await this.putOrUnavailable(prepared);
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
      await this.deleteFileQuietly(prepared.relativePath, 'compensate');
      throw error;
    }
  }

  // 저장소 실패는 503으로 바꾼다. 아직 DB에 기록하기 전이라 정리할 것이 없다.
  // 원인은 로그에 오류 이름만 남긴다(원문에 자격 정보·서명이 섞일 수 있다).
  private async putOrUnavailable(prepared: PreparedMedia): Promise<void> {
    try {
      await this.storage.put(prepared.relativePath, prepared.buffer, prepared.mimeType);
    } catch (error) {
      this.logger.error(
        { key: prepared.relativePath, ...summarizeStorageError(error) },
        'Failed to store media file',
      );
      throw mediaStorageUnavailable();
    }
  }

  // 파일 삭제 실패는 요청을 실패시키지 않는다. 보상 삭제면 원래 오류를, 일반 삭제면 성공(행은 지워짐)을 그대로 돌려준다.
  // 남은 파일은 고아 객체라 나중에 찾아 지울 수 있도록 키를 구조화 로그로 남긴다.
  private async deleteFileQuietly(relativePath: string, cause: OrphanCause): Promise<void> {
    try {
      await this.storage.delete(relativePath);
    } catch (error) {
      this.logger.warn(
        { key: relativePath, action: cause, ...summarizeStorageError(error) },
        'Orphaned media file: failed to delete stored file',
      );
    }
  }
}

type Usage = { ownerType: string; ownerId: string };

// 추적된 사용처(MediaUsage)와, 글·작업본 텍스트에 파일 UUID가 들어 있는 곳의 합집합(중복 없음).
// 추적이 놓친 URL 표기(백틱 코드, 직접 입력한 파일명 등)가 있어도 삭제로 링크가 깨지지 않게 하는 안전장치다.
async function findAllUsages(
  tx: Prisma.TransactionClient,
  id: string,
  path: string,
): Promise<MediaUsageDto[]> {
  const tracked = await tx.mediaUsage.findMany({
    where: { mediaId: id },
    select: { ownerType: true, ownerId: true },
  });
  const byUuid = await findUsagesByUuid(tx, path);
  const unique = new Map<string, Usage>();
  for (const usage of [...tracked, ...byUuid]) {
    unique.set(`${usage.ownerType}:${usage.ownerId}`, usage);
  }
  return [...unique.values()].sort(
    (a, b) => a.ownerType.localeCompare(b.ownerType) || a.ownerId.localeCompare(b.ownerId),
  ) as MediaUsageDto[];
}

const UUID_IN_FILE_NAME = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// 원래 파일 이름 부분 일치(대소문자 무시). 공백만이면 거르지 않는다.
// macOS가 올린 한글 이름은 자모로 풀린 형태(NFD)일 수 있어 검색어를 NFC·NFD 둘 다로 찾는다.
// Prisma contains는 % _ \를 이스케이프하지 않아(통합 테스트로 확인) 직접 이스케이프해 넘긴다.
function originalNameFilter(q: string | undefined): Prisma.MediaWhereInput[] | undefined {
  const keyword = q?.trim() ?? '';
  if (keyword === '') return undefined;
  const forms = new Set([keyword.normalize('NFC'), keyword.normalize('NFD')]);
  return [...forms].map((form) => ({
    originalName: { contains: escapeLike(form), mode: 'insensitive' },
  }));
}

// LIKE의 와일드카드(% _)와 이스케이프 문자(\)를 글자 그대로 찾도록 이스케이프한다.
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

// 글·작업본의 본문·커버에서 파일 UUID를 대소문자 무시로 찾는다. UUID가 없는 경로(시드 등)는 건너뛴다.
// 한계: 이 검사 직후에 커밋되는 저장은 볼 수 없다. 그 저장이 URL 형태로 이 파일을 참조하면 사용처 추적(FOR KEY SHARE와
// FOR UPDATE의 직렬화)이 막고, 파일명만 적은 글은 이 검사 시점까지의 커밋만 보호된다.
async function findUsagesByUuid(tx: Prisma.TransactionClient, path: string): Promise<Usage[]> {
  const uuid = UUID_IN_FILE_NAME.exec(path.split('/').pop() ?? '')?.[0];
  if (uuid === undefined) return [];
  const pattern = `%${escapeLike(uuid)}%`;
  return tx.$queryRaw<Usage[]>`
    SELECT 'post'::text AS "ownerType", id::text AS "ownerId" FROM posts
    WHERE content_md ILIKE ${pattern} OR cover_image_url ILIKE ${pattern}
    UNION
    SELECT 'post_draft'::text, id::text FROM post_drafts
    WHERE content_md ILIKE ${pattern} OR cover_image_url ILIKE ${pattern}`;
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
