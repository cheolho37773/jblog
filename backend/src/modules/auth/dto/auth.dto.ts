import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';

export const LOGIN_AUDIT_RESULTS = ['SUCCESS', 'DENIED', 'ERROR'] as const;
export type LoginAuditResult = (typeof LOGIN_AUDIT_RESULTS)[number];

// GitHub가 콜백에 붙여 보내는 값. state는 로그인 시작 때 발급한 값과 대조한다(M3-02).
export class GithubCallbackQueryDto {
  @ApiProperty()
  @IsString()
  code!: string;

  @ApiProperty()
  @IsString()
  state!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({ description: 'true면 모든 기기에서 로그아웃(tokenVersion 증가)' })
  @IsOptional()
  @IsBoolean()
  all?: boolean;
}

export class MeDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  githubLogin!: string;

  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;
}

export class LoginAuditDto {
  @ApiProperty({ type: String, example: '1', description: 'BigInt ID는 문자열' })
  id!: string;

  @ApiProperty({ enum: LOGIN_AUDIT_RESULTS })
  result!: LoginAuditResult;

  @ApiProperty({ type: String, nullable: true })
  githubLogin!: string | null;

  @ApiProperty({ type: String, nullable: true })
  userAgent!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class SessionDto {
  @ApiProperty({ format: 'uuid', description: 'refresh 토큰 ID' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ description: '지금 요청에 쓰인 세션인지' })
  current!: boolean;
}

export class SecurityOverviewDto {
  @ApiProperty({ type: [LoginAuditDto], description: '최근 20건' })
  loginAudits!: LoginAuditDto[];

  @ApiProperty({ type: [SessionDto] })
  sessions!: SessionDto[];
}
