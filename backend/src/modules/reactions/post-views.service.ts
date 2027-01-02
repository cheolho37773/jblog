import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { seoulDate } from '../../common/time/seoul-date';
import type { AppEnv } from '../../config/env.validation';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { publishedPostSql } from '../posts/published-post';
import { createVisitorHash } from './visitor-hash';

export interface Visitor {
  ip: string;
  userAgent: string;
}

interface PostView {
  postId: number;
  visitorHash: string;
  /** 한국 날짜(YYYY-MM-DD) */
  date: string;
}

export type RecordViewResult = 'recorded' | 'duplicate' | 'post-missing';

// 조회수 = 하루 단위 고유 방문 조회 (백엔드 §5.2).
@Injectable()
export class PostViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppEnv, true>,
  ) {}

  async isPublished(slug: string, now: Date = new Date()): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT id FROM posts WHERE slug = ${slug} AND ${publishedPostSql(now)}`;
    return rows.length > 0;
  }

  /** 같은 방문자의 같은 날 두 번째 조회부터는 세지 않는다. */
  async record(slug: string, visitor: Visitor, now: Date = new Date()): Promise<RecordViewResult> {
    const today = seoulDate(now);
    const visitorHash = createVisitorHash({
      ...visitor,
      salt: this.visitorHashSalt(),
      date: today,
    });
    return this.prisma.$transaction(async (tx) => {
      const postId = await this.lockPublishedPost(tx, slug, now);
      if (postId === null) return 'post-missing';
      if (!(await this.insertViewLog(tx, { postId, visitorHash, date: today }))) return 'duplicate';
      await this.countView(tx, postId, today);
      return 'recorded';
    });
  }

  // 켜져 있을 때만 부른다. 그때 값이 있는 것은 환경변수 검증이 보장하지만, 빈 값으로 해시하는 일은 여기서도 막는다.
  private visitorHashSalt(): string {
    const salt = this.config.get('VISITOR_HASH_SALT', { infer: true });
    if (!salt) throw new Error('VISITOR_HASH_SALT is required to record views');
    return salt;
  }

  // 글 행을 갱신할 세기로 먼저 잠근다. 기록을 넣은 뒤 잠금을 올리면 글 삭제와 서로 기다릴 수 있고,
  // 잠그지 않으면 확인과 기록 사이에 글이 지워져 외래 키 오류(500)가 난다.
  private async lockPublishedPost(
    tx: Prisma.TransactionClient,
    slug: string,
    now: Date,
  ): Promise<number | null> {
    const [post] = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM posts WHERE slug = ${slug} AND ${publishedPostSql(now)}
      FOR NO KEY UPDATE`;
    return post?.id ?? null;
  }

  private async insertViewLog(tx: Prisma.TransactionClient, view: PostView): Promise<boolean> {
    const inserted = await tx.$executeRaw`
      INSERT INTO post_view_logs (post_id, visitor_hash, viewed_on)
      VALUES (${view.postId}, ${view.visitorHash}, ${view.date}::date)
      ON CONFLICT DO NOTHING`;
    return inserted > 0;
  }

  // Prisma의 update는 updated_at도 바꾼다. 조회는 글 수정이 아니므로 SQL로 숫자만 올린다.
  private async countView(
    tx: Prisma.TransactionClient,
    postId: number,
    today: string,
  ): Promise<void> {
    await tx.$executeRaw`UPDATE posts SET view_count = view_count + 1 WHERE id = ${postId}`;
    await tx.$executeRaw`
      INSERT INTO post_daily_views (post_id, date, views)
      VALUES (${postId}, ${today}::date, 1)
      ON CONFLICT (post_id, date) DO UPDATE SET views = post_daily_views.views + 1`;
  }
}
