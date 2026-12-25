import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Scope, type Tx } from '../admin-posts/admin-post-transaction';
import { clearMediaUsages, experienceOwner, MediaUsageService } from '../media/media-usage.service';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import type {
  CreateExperienceDto,
  ReorderIdsDto,
  UpdateExperienceDto,
} from './dto/portfolio-request.dto';
import type { AdminExperienceDto } from './dto/portfolio-response.dto';
import {
  experienceDatesReversed,
  experienceNotFound,
  experienceOrderOutdated,
} from './portfolio-errors';
import { pickChanged } from './portfolio-changes';
import { fromDateOnly } from './portfolio-mapper';
import {
  findAdminExperience,
  isSameIdSet,
  listAdminExperiences,
  lockExperienceRow,
  lockExperienceStructure,
  nextExperienceSortOrder,
} from './portfolio-queries';

export const REASON_EXPERIENCE_CHANGED = 'experience_changed';
const EXPERIENCE_CHANGED_EVENT = { tags: ['experiences'], reason: REASON_EXPERIENCE_CHANGED };

// 저장될 최종 값으로 본다: 같은 날은 허용, 끝나는 날이 없으면(Present) 항상 유효. 'YYYY-MM-DD'는 문자열 비교가 날짜 비교다.
function assertDatesInOrder(startedOn: string, endedOn: string | null): void {
  if (endedOn !== null && endedOn < startedOn) throw experienceDatesReversed();
}

const TEXT_FIELDS = ['company', 'role', 'description', 'logoUrl'] as const;
const DATE_FIELDS = ['startedOn', 'endedOn'] as const;

// 지금 값과 다른 필드만 DB에 쓸 값으로 바꿔 담는다(날짜는 UTC 자정 Date, endedOn의 null은 Present).
function changedFieldsOf(
  current: AdminExperienceDto,
  dto: UpdateExperienceDto,
): Prisma.ExperienceUpdateInput {
  const texts = pickChanged(current, dto, TEXT_FIELDS);
  const dates = pickChanged(current, dto, DATE_FIELDS);
  return {
    ...texts,
    ...(dates.startedOn !== undefined && { startedOn: fromDateOnly(dates.startedOn) }),
    ...(dates.endedOn !== undefined && {
      endedOn: dates.endedOn === null ? null : fromDateOnly(dates.endedOn),
    }),
  };
}

// 관리자 경력 관리 (백엔드 §5.1-e). 잠금 순서: 구조 advisory → 경력 행 → media 행(id 순).
@Injectable()
export class AdminExperiencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
    private readonly usages: MediaUsageService,
  ) {}

  list(): Promise<AdminExperienceDto[]> {
    return listAdminExperiences(this.prisma);
  }

  create(dto: CreateExperienceDto): Promise<AdminExperienceDto> {
    const endedOn = dto.endedOn ?? null;
    assertDatesInOrder(dto.startedOn, endedOn);
    return this.transact(async ({ tx, record }) => {
      await lockExperienceStructure(tx);
      const created = await tx.experience.create({
        data: {
          company: dto.company,
          role: dto.role,
          description: dto.description,
          logoUrl: dto.logoUrl ?? null,
          startedOn: fromDateOnly(dto.startedOn),
          endedOn: endedOn === null ? null : fromDateOnly(endedOn),
          sortOrder: await nextExperienceSortOrder(tx),
        },
      });
      await this.usages.replaceUsagesOfUrls(tx, experienceOwner(created.id), [created.logoUrl]);
      await record(EXPERIENCE_CHANGED_EVENT);
      return this.loadOrThrow(tx, created.id);
    });
  }

  update(id: number, dto: UpdateExperienceDto): Promise<AdminExperienceDto> {
    return this.transact(async ({ tx, record }) => {
      // 행 잠금 뒤에 읽어야 동시 수정의 날짜가 서로를 덮어 역전되지 않는다(규약 E3·O2).
      if (!(await lockExperienceRow(tx, id))) throw experienceNotFound();
      const current = await this.loadOrThrow(tx, id);
      const changes = changedFieldsOf(current, dto);
      if (Object.keys(changes).length === 0) return current;
      assertDatesInOrder(
        dto.startedOn ?? current.startedOn,
        dto.endedOn === undefined ? current.endedOn : dto.endedOn,
      );
      await tx.experience.update({ where: { id }, data: changes });
      if (dto.logoUrl !== undefined) {
        await this.usages.replaceUsagesOfUrls(tx, experienceOwner(id), [dto.logoUrl]);
      }
      await record(EXPERIENCE_CHANGED_EVENT);
      return this.loadOrThrow(tx, id);
    });
  }

  reorder(dto: ReorderIdsDto): Promise<AdminExperienceDto[]> {
    return this.transact(async ({ tx, record }) => {
      await lockExperienceStructure(tx);
      const current = await listAdminExperiences(tx);
      if (
        !isSameIdSet(
          dto.ids,
          current.map((experience) => experience.id),
        )
      ) {
        throw experienceOrderOutdated(current);
      }
      await tx.$executeRaw`
        UPDATE experiences SET sort_order = ordered.position - 1
          FROM unnest(${dto.ids}::int[]) WITH ORDINALITY AS ordered(id, position)
         WHERE experiences.id = ordered.id`;
      await record(EXPERIENCE_CHANGED_EVENT);
      return listAdminExperiences(tx);
    });
  }

  remove(id: number): Promise<void> {
    return this.transact(async ({ tx, record }) => {
      await lockExperienceStructure(tx);
      if (!(await lockExperienceRow(tx, id))) throw experienceNotFound();
      await clearMediaUsages(tx, experienceOwner(id));
      await tx.experience.delete({ where: { id } });
      await record(EXPERIENCE_CHANGED_EVENT);
    });
  }

  private async loadOrThrow(tx: Tx, id: number): Promise<AdminExperienceDto> {
    const experience = await findAdminExperience(tx, id);
    if (experience === null) throw experienceNotFound();
    return experience;
  }

  private transact<T>(work: (scope: Scope) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, this.outbox, work);
  }
}
