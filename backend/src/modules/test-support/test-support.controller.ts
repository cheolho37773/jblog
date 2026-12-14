import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../../common/auth/auth-method.decorators';
import { CreateFailedEventsDto } from './test-support.dto';
import { TestSupportService } from './test-support.service';

// NODE_ENV=test 전용 데이터 초기화·작업 실행 (M3-E 규약 1). 인증이 없으므로 운영·개발 앱에는 모듈 자체를 불러오지 않는다.
// 문서(OpenAPI)에도 넣지 않는다.
@ApiExcludeController()
@Controller('test-support')
@Public()
export class TestSupportController {
  constructor(private readonly testSupport: TestSupportService) {}

  @Post('reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reset(): Promise<void> {
    await this.testSupport.reset();
  }

  @Post('jobs/run')
  @HttpCode(HttpStatus.OK)
  runJobs(): Promise<{ scheduled: number; processed: number }> {
    return this.testSupport.runJobs();
  }

  // 캐시 갱신 실패 배너 시나리오용: 이미 한도까지 실패한 이벤트를 바로 만든다. 본문이 없으면 1건.
  @Post('revalidate/failed')
  createFailedEvents(@Body() body: CreateFailedEventsDto): Promise<{ ids: string[] }> {
    return this.testSupport.createFailedEvents(body.count);
  }
}
