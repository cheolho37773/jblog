import { Injectable } from '@nestjs/common';
import { RevalidateCleanup } from './revalidate-cleanup.job';
import { RevalidateWorker } from './revalidate-worker.service';
import { ScheduledPublishJob } from './scheduled-publish.job';

// 주기 실행 대상 세 작업을 한 번에 주입받기 위한 묶음.
@Injectable()
export class RevalidateJobs {
  constructor(
    readonly worker: RevalidateWorker,
    readonly scheduledPublish: ScheduledPublishJob,
    readonly cleanup: RevalidateCleanup,
  ) {}
}
