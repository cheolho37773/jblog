import { Module } from '@nestjs/common';
import { SessionModule } from '../auth/session.module';
import { TestAuthController } from './test-auth.controller';
import { TestSessionService } from './test-session.service';

// 테스트 런타임 전용 모듈(M3-02 규약 12). 비밀번호·개발용 우회 로그인이 아니다.
// 이 파일은 app.module이 NODE_ENV=test일 때만 실행 시 불러온다. 정적으로 import하지 않는다.
@Module({
  imports: [SessionModule],
  controllers: [TestAuthController],
  providers: [TestSessionService],
})
export class TestAuthModule {}
