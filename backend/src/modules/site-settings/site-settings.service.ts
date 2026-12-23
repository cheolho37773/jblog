import { Injectable } from '@nestjs/common';
import type { PublicTheme } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Tx } from '../admin-posts/admin-post-transaction';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import type { SiteSettingsDto } from './dto/site-settings.dto';

export const REASON_SITE_SETTINGS_CHANGED = 'site_settings_changed';
const SITE_SETTINGS_CHANGED_EVENT = {
  tags: ['site-settings'],
  reason: REASON_SITE_SETTINGS_CHANGED,
};

// 설정 행은 id = 1 하나뿐이다. 다른 id는 읽지도 쓰지도 않는다.
const SETTINGS_ROW_ID = 1;
const DEFAULT_PUBLIC_THEME: PublicTheme = 'SYSTEM';

// 동시 PATCH를 줄 세우려고 행을 먼저 만들어 두고(이미 있으면 그대로) 잠근 뒤 읽는다.
// 이렇게 하면 "이전 값"이 항상 직전 커밋의 값이라 이벤트가 실제 변경 수만큼만 남는다.
async function lockCurrentTheme(tx: Tx): Promise<PublicTheme> {
  await tx.$executeRaw`
    INSERT INTO site_settings (id, public_theme, updated_at)
    VALUES (${SETTINGS_ROW_ID}, ${DEFAULT_PUBLIC_THEME}::public_theme, now())
    ON CONFLICT (id) DO NOTHING`;
  const rows = await tx.$queryRaw<Array<{ public_theme: PublicTheme }>>`
    SELECT public_theme FROM site_settings WHERE id = ${SETTINGS_ROW_ID} FOR UPDATE`;
  return rows[0]!.public_theme;
}

// 공개 화면 테마 (백엔드 §5.1-d). 공개·관리자 조회와 저장이 같은 Service를 쓴다.
@Injectable()
export class SiteSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  // 행이 없으면 기기 설정(SYSTEM)으로 본다.
  async get(): Promise<SiteSettingsDto> {
    const row = await this.prisma.siteSetting.findUnique({ where: { id: SETTINGS_ROW_ID } });
    return { publicTheme: row?.publicTheme ?? DEFAULT_PUBLIC_THEME };
  }

  setPublicTheme(publicTheme: PublicTheme): Promise<SiteSettingsDto> {
    return runInTransaction(this.prisma, this.outbox, async ({ tx, record }) => {
      const current = await lockCurrentTheme(tx);
      // 같은 값이면 쓰지 않고 이벤트도 남기지 않는다.
      if (current === publicTheme) return { publicTheme };
      await tx.siteSetting.update({ where: { id: SETTINGS_ROW_ID }, data: { publicTheme } });
      await record(SITE_SETTINGS_CHANGED_EVENT);
      return { publicTheme };
    });
  }
}
