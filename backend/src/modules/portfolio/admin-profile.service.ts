import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction } from '../admin-posts/admin-post-transaction';
import { MediaUsageService, profileOwner } from '../media/media-usage.service';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import type { UpdateProfileDto } from './dto/portfolio-request.dto';
import type { AdminProfileDto } from './dto/portfolio-response.dto';
import { profileNotFound } from './portfolio-errors';
import { toAdminProfile } from './portfolio-mapper';
import { lockProfileSave } from './portfolio-queries';

export const REASON_PROFILE_CHANGED = 'profile_changed';
const PROFILE_CHANGED_EVENT = { tags: ['profile'], reason: REASON_PROFILE_CHANGED };

// 프로필은 단일 행(id = 1)이다.
const PROFILE_ROW_ID = 1;

// 관리자 프로필 (백엔드 §5.1-e). 잠금 순서: 저장 advisory → 프로필 행 → media 행(id 순).
@Injectable()
export class AdminProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
    private readonly usages: MediaUsageService,
  ) {}

  async get(): Promise<AdminProfileDto> {
    const row = await this.prisma.profile.findUnique({ where: { id: PROFILE_ROW_ID } });
    if (row === null) throw profileNotFound();
    return toAdminProfile(row);
  }

  // 전체 교체. 같은 값 비교는 하지 않는다: 저장 버튼을 눌러야만 일어나고 갱신은 멱등이라 항상 이벤트를 남긴다(규약 F3).
  replace(dto: UpdateProfileDto): Promise<AdminProfileDto> {
    return runInTransaction(this.prisma, this.outbox, async ({ tx, record }) => {
      // 행이 없는 첫 저장까지 줄 세운다. 그래야 최종 행의 URL과 사용처가 항상 같은 저장의 것이다.
      await lockProfileSave(tx);
      const fields = {
        name: dto.name,
        title: dto.title,
        headline: dto.headline,
        intro: dto.intro,
        bio: dto.bio,
        email: dto.email,
        avatarUrl: dto.avatarUrl,
        resumeUrl: dto.resumeUrl,
        // 항목마다 type·url만 저장한다(보낸 순서 그대로).
        socialLinks: dto.socialLinks.map(({ type, url }) => ({ type, url })),
      };
      const saved = await tx.profile.upsert({
        where: { id: PROFILE_ROW_ID },
        create: { id: PROFILE_ROW_ID, ...fields },
        update: fields,
      });
      await this.usages.replaceUsagesOfUrls(tx, profileOwner(), [dto.avatarUrl, dto.resumeUrl]);
      await record(PROFILE_CHANGED_EVENT);
      return toAdminProfile(saved);
    });
  }
}
