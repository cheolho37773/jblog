import { Injectable } from '@nestjs/common';
import type { SiteMenuKey } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { runInTransaction, type Tx } from '../admin-posts/admin-post-transaction';
import { RevalidateOutbox } from '../revalidate/revalidate-outbox.service';
import { SITE_MENU_ORDER, type SiteMenuDto } from './dto/site-menu.dto';

export const REASON_SITE_MENU_CHANGED = 'site_menu_changed';
const SITE_MENU_CHANGED_EVENT = { tags: ['site-menus'], reason: REASON_SITE_MENU_CHANGED };

// 행이 없는 key는 활성으로 본다(§5.1-c). 표가 비어도 공개 메뉴가 사라지지 않게 한다.
async function listMenus(db: Pick<Tx, 'siteMenu'>): Promise<SiteMenuDto[]> {
  const rows = await db.siteMenu.findMany();
  const stored = new Map(rows.map((row) => [row.key, row.isActive]));
  return SITE_MENU_ORDER.map((key) => ({ key, isActive: stored.get(key) ?? true }));
}

// 같은 key의 동시 PATCH를 줄 세우려고 행을 먼저 만들어 두고(이미 있으면 그대로) 잠근 뒤 읽는다.
// 이렇게 하면 "이전 값"이 항상 직전 커밋의 값이라 이벤트가 실제 변경 수만큼만 남는다.
async function lockCurrentValue(tx: Tx, key: SiteMenuKey): Promise<boolean> {
  await tx.$executeRaw`
    INSERT INTO site_menus ("key", is_active) VALUES (${key}::site_menu_key, true)
    ON CONFLICT ("key") DO NOTHING`;
  const rows = await tx.$queryRaw<Array<{ is_active: boolean }>>`
    SELECT is_active FROM site_menus WHERE "key" = ${key}::site_menu_key FOR UPDATE`;
  return rows[0]!.is_active;
}

// 공개 메인메뉴 표시 여부 (백엔드 §5.1-c). 공개·관리자 조회와 토글이 같은 Service를 쓴다.
@Injectable()
export class SiteMenusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: RevalidateOutbox,
  ) {}

  list(): Promise<SiteMenuDto[]> {
    return listMenus(this.prisma);
  }

  setActive(key: SiteMenuKey, isActive: boolean): Promise<SiteMenuDto> {
    return runInTransaction(this.prisma, this.outbox, async ({ tx, record }) => {
      const wasActive = await lockCurrentValue(tx, key);
      // 같은 값이면 쓰지 않고 이벤트도 남기지 않는다.
      if (wasActive === isActive) return { key, isActive };
      await tx.siteMenu.update({ where: { key }, data: { isActive } });
      await record(SITE_MENU_CHANGED_EVENT);
      return { key, isActive };
    });
  }
}
