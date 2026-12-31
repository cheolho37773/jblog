import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { VALIDATION_FAILED_CODE } from '../../common/errors/validation-failed';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Tx } from '../admin-posts/admin-post-transaction';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import type { SiteSettingsDto, UpdateSiteSettingsDto } from './dto/site-settings.dto';

export const REASON_SITE_SETTINGS_CHANGED = 'site_settings_changed';
const SITE_SETTINGS_CHANGED_EVENT = {
  tags: ['site-settings'],
  reason: REASON_SITE_SETTINGS_CHANGED,
};

// 설정 행은 id = 1 하나뿐이다. 다른 id는 읽지도 쓰지도 않는다.
const SETTINGS_ROW_ID = 1;

// 행이 없을 때의 값이자, 행을 처음 만들 때의 값. 이 한 곳에서만 정한다.
const DEFAULT_SETTINGS: SiteSettingsDto = {
  publicTheme: 'SYSTEM',
  showHomeProfile: false,
  showHomeTechStacks: false,
  showHomeProjects: false,
};

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as Array<keyof SiteSettingsDto>;

function pickSettings(row: SiteSettingsDto): SiteSettingsDto {
  return {
    publicTheme: row.publicTheme,
    showHomeProfile: row.showHomeProfile,
    showHomeTechStacks: row.showHomeTechStacks,
    showHomeProjects: row.showHomeProjects,
  };
}

// 보낸(undefined가 아닌) 필드만 모은다. 생략은 "바꾸지 않음"이다.
function sentFields(request: UpdateSiteSettingsDto): UpdateSiteSettingsDto {
  const sent: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) {
    if (request[key] !== undefined) sent[key] = request[key];
  }
  return sent as UpdateSiteSettingsDto;
}

// 보낸 값 중 현재와 다른 것만 남긴다.
function changedFields(
  current: SiteSettingsDto,
  sent: UpdateSiteSettingsDto,
): UpdateSiteSettingsDto {
  const changed: Record<string, unknown> = {};
  for (const key of SETTING_KEYS) {
    if (sent[key] !== undefined && sent[key] !== current[key]) changed[key] = sent[key];
  }
  return changed as UpdateSiteSettingsDto;
}

// 동시 PATCH를 줄 세우려고 행을 먼저 만들어 두고(이미 있으면 그대로) 잠근 뒤 읽는다.
// 이렇게 하면 "이전 값"이 항상 직전 커밋의 값이라 이벤트가 실제 변경 수만큼만 남는다.
async function lockCurrentSettings(tx: Tx): Promise<SiteSettingsDto> {
  await tx.$executeRaw`
    INSERT INTO site_settings (id, public_theme, show_home_profile, show_home_tech_stacks, show_home_projects, updated_at)
    VALUES (${SETTINGS_ROW_ID}, ${DEFAULT_SETTINGS.publicTheme}::public_theme,
      ${DEFAULT_SETTINGS.showHomeProfile}, ${DEFAULT_SETTINGS.showHomeTechStacks},
      ${DEFAULT_SETTINGS.showHomeProjects}, now())
    ON CONFLICT (id) DO NOTHING`;
  await tx.$queryRaw`SELECT id FROM site_settings WHERE id = ${SETTINGS_ROW_ID} FOR UPDATE`;
  const row = await tx.siteSetting.findUniqueOrThrow({ where: { id: SETTINGS_ROW_ID } });
  return pickSettings(row);
}

// 공개 화면 테마와 Home 섹션 표시 (백엔드 §5.1-d). 공개·관리자 조회와 저장이 같은 Service를 쓴다.
@Injectable()
export class SiteSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  // 행이 없으면 초기값(SYSTEM, 섹션 모두 꺼짐)으로 본다.
  async get(): Promise<SiteSettingsDto> {
    const row = await this.prisma.siteSetting.findUnique({ where: { id: SETTINGS_ROW_ID } });
    return row ? pickSettings(row) : { ...DEFAULT_SETTINGS };
  }

  update(request: UpdateSiteSettingsDto): Promise<SiteSettingsDto> {
    const sent = sentFields(request);
    // 빈 요청은 행도 이벤트도 만들지 않고 거절한다.
    if (Object.keys(sent).length === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        VALIDATION_FAILED_CODE,
        'at least one setting must be sent',
      );
    }
    return runInTransaction(this.prisma, this.outbox, async ({ tx, record }) => {
      const current = await lockCurrentSettings(tx);
      const changed = changedFields(current, sent);
      // 모두 같은 값이면 쓰지 않고 이벤트도 남기지 않는다.
      if (Object.keys(changed).length === 0) return current;
      await tx.siteSetting.update({ where: { id: SETTINGS_ROW_ID }, data: changed });
      await record(SITE_SETTINGS_CHANGED_EVENT);
      return { ...current, ...changed };
    });
  }
}
