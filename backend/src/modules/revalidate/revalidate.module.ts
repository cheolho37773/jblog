import { type DynamicModule, Module } from '@nestjs/common';
import { RevalidateAdminService } from './revalidate-admin.service';
import { RevalidateCleanup } from './revalidate-cleanup.job';
import { RevalidateJobs } from './revalidate-jobs';
import { RevalidateOutbox } from './revalidate-outbox.service';
import { RevalidateScheduler } from './revalidate-scheduler.service';
import { FetchRevalidateTransport, RevalidateTransport } from './revalidate-transport';
import { RevalidateWorker } from './revalidate-worker.service';
import { RevalidateController } from './revalidate.controller';
import { ScheduledPublishJob } from './scheduled-publish.job';

export interface RevalidateModuleOptions {
  /** web 전송 구현. 테스트가 가짜를 넣는다(M3-04 규약 3). 없으면 실제 web에 HTTP로 보낸다. */
  revalidateTransport?: RevalidateTransport;
}

// 캐시 갱신 outbox (백엔드 §5.7). 기록 서비스는 글·프로젝트 모듈(M3-05~)이 가져다 쓴다.
@Module({})
export class RevalidateModule {
  static register(options: RevalidateModuleOptions = {}): DynamicModule {
    const transportProvider = options.revalidateTransport
      ? { provide: RevalidateTransport, useValue: options.revalidateTransport }
      : { provide: RevalidateTransport, useClass: FetchRevalidateTransport };
    return {
      module: RevalidateModule,
      global: true, // 테스트 지원 모듈이 같은 인스턴스의 작업을 주입받도록 한다(M3-E)
      controllers: [RevalidateController],
      providers: [
        transportProvider,
        RevalidateOutbox,
        RevalidateWorker,
        ScheduledPublishJob,
        RevalidateCleanup,
        RevalidateAdminService,
        RevalidateJobs,
        RevalidateScheduler,
      ],
      exports: [RevalidateOutbox, RevalidateJobs],
    };
  }
}
