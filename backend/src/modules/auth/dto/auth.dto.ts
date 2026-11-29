import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

export const LOGIN_AUDIT_RESULTS = ['SUCCESS', 'DENIED', 'ERROR'] as const;
export type LoginAuditResult = (typeof LOGIN_AUDIT_RESULTS)[number];

// 쿼리스트링의 'true'/'false'만 boolean으로 바꾼다. 그 밖의 값은 그대로 두어 검증에서 거절된다.
function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

// POST /auth/logout?all=true (백엔드 §4.3)
export class LogoutQueryDto {
  @ApiPropertyOptional({
    type: Boolean,
    description: 'true면 모든 기기에서 로그아웃(tokenVersion 증가)',
  })
  @IsOptional()
  @Transform(toBoolean)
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
