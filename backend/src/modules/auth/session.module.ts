import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AccessTokenService } from './access-token.service';
import { AdminAuthenticator } from './admin-authenticator.service';
import { SessionService } from './session.service';

// 세션(jb_at·jb_rt) 발급·검증. 로그인(AuthModule), 테스트 세션(TestAuthModule), 조회 기록의 관리자 제외(ReactionsModule)가
// 같은 구현을 쓰도록 따로 둔다.
// 서명 값은 AccessTokenService가 ConfigService에서 읽어 호출마다 넘기므로 JwtModule에는 설정을 두지 않는다.
@Module({
  imports: [JwtModule.register({})],
  providers: [AccessTokenService, SessionService, AdminAuthenticator],
  exports: [AccessTokenService, SessionService, AdminAuthenticator],
})
export class SessionModule {}
