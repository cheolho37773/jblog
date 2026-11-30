import { Module } from '@nestjs/common';
import { TestSupportController } from './test-support.controller';
import { TestSupportService } from './test-support.service';

// 테스트 런타임 전용 모듈(M3-E 규약 1). app.module이 NODE_ENV=test일 때만 실행 시 불러온다. 정적으로 import하지 않는다.
// RevalidateJobs는 전역으로 올린 RevalidateModule에서 받는다(옵션이 다른 인스턴스를 또 만들지 않기 위해).
@Module({
  controllers: [TestSupportController],
  providers: [TestSupportService],
})
export class TestSupportModule {}
