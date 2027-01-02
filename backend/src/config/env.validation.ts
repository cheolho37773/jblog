import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  ValidateIf,
  Max,
  MinLength,
  Min,
  registerDecorator,
  type ValidationOptions,
  validateSync,
} from 'class-validator';

export const NODE_ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

export const MEDIA_STORAGE_KINDS = ['local', 's3'] as const;
export type MediaStorageKind = (typeof MEDIA_STORAGE_KINDS)[number];

const MIN_PORT = 1;
const MAX_PORT = 65535;
// 내부 API 키의 최소 길이. 추측하기 쉬운 짧은 값을 막는다.
const MIN_INTERNAL_API_KEY_LENGTH = 16;
const DIGITS_ONLY = /^\d+$/;
// JWT 서명 값의 최소 길이. HS256(SHA-256) 출력 길이인 256bit보다 짧은 값을 막는다(M3-02 규약 11).
const MIN_JWT_SIGNING_LENGTH = 32;
// 캐시 갱신 공유 비밀값의 최소 길이(M3-04 규약 8).
const MIN_REVALIDATE_SECRET_LENGTH = 32;
// 방문자 해시에 섞는 값의 최소 길이(M6-01 규약 2).
const MIN_VISITOR_HASH_SALT_LENGTH = 32;
// GitHub 숫자 사용자 ID. 0으로 시작하거나 부호·소수점·공백이 있는 값은 받지 않는다.
const POSITIVE_INTEGER_STRING = /^[1-9]\d*$/;
// http(s) 주소로 받는 스킴. GitHub OAuth 콜백(로컬 개발은 http://localhost, 접근 통제 04 §1.3),
// 캐시 갱신 주소, S3 엔드포인트(클러스터 안 주소는 http일 수 있다)에 쓴다.
const HTTP_URL_PROTOCOLS = ['http:', 'https:'];

// node-postgres(Prisma 드라이버 어댑터)가 받는 스킴. Testcontainers는 postgres://를 쓴다.
const DATABASE_URL_PROTOCOLS = ['postgres:', 'postgresql:'];

// 공개 URL 앞부분은 뒤의 '/'를 떼어 둔다: `${base}/${path}`로 이어 붙일 때 '//'가 생기지 않고,
// 본문에서 업로드 URL을 찾는 비교도 한 가지 모양만 다루면 된다(M3-08 규약 1).
function trimTrailingSlashes({ value }: { value: unknown }): unknown {
  if (typeof value === 'string') return value.replace(/\/+$/, '');
  return value;
}

// 환경변수는 항상 문자열로 들어온다. 숫자만으로 된 문자열만 변환해서
// '40.5'·'4e3'·''·'abc' 같은 값은 변환하지 않고 검증에서 거부한다.
function toPortNumber({ value }: { value: unknown }): unknown {
  if (typeof value === 'string' && DIGITS_ONLY.test(value)) return Number(value);
  return value;
}

// 'true'·'false'만 변환한다. '1'·'TRUE' 같은 값은 그대로 두어 검증에서 거부한다:
// 조용히 꺼짐으로 보면 켰다고 생각한 기능이 동작하지 않는다.
function toBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

// class-validator의 IsUrl은 기본 옵션에서 postgres 스킴·TLD 없는 호스트(localhost)·자격 정보를 거부하므로
// URL 파서로 직접 확인한다. 스킴과 호스트만 본다: 사용자·비밀번호·쿼리 파라미터는 환경마다 다르다.
export function isDatabaseUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return DATABASE_URL_PROTOCOLS.includes(url.protocol) && url.hostname !== '';
}

// 메시지에는 규칙만 담는다. 값에 비밀번호가 들어 있으므로 $value를 쓰지 않는다.
function IsDatabaseUrl(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isDatabaseUrl',
      target: target.constructor,
      propertyName: String(propertyName),
      options: {
        message: '$property must be a postgres:// or postgresql:// URL with a host',
        ...options,
      },
      validator: { validate: isDatabaseUrl },
    });
  };
}

function isHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return HTTP_URL_PROTOCOLS.includes(url.protocol) && url.hostname !== '';
}

function IsHttpUrl(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isHttpUrl',
      target: target.constructor,
      propertyName: String(propertyName),
      options: { message: '$property must be an http:// or https:// URL with a host', ...options },
      validator: { validate: isHttpUrl },
    });
  };
}

// S3_* 변수는 MEDIA_STORAGE=s3일 때만 검사한다.
function isS3Storage(env: AppEnv): boolean {
  return env.MEDIA_STORAGE === 's3';
}

export class AppEnv {
  @IsIn(NODE_ENVIRONMENTS)
  NODE_ENV!: NodeEnvironment;

  @Transform(toPortNumber)
  @IsInt()
  @Min(MIN_PORT)
  @Max(MAX_PORT)
  API_PORT!: number;

  // 접속 정보(비밀번호 포함). 로그·에러 메시지에 출력하지 않는다 (개요 §6-b).
  @IsDatabaseUrl()
  DATABASE_URL!: string;

  // 프론트 서버가 /internal/*을 부를 때 쓰는 공유 키(비밀값). 메시지에는 이름만 담는다(개요 §6-b).
  @IsString()
  @MinLength(MIN_INTERNAL_API_KEY_LENGTH)
  INTERNAL_API_KEY!: string;

  // 아래 인증 값은 모두 필수이고 기본값이 없다(M3-02 규약 11, 개요 §6-b).
  // access JWT(jb_at) 서명 값. 프론트 middleware도 같은 값으로 검증한다(접근 통제 04 §1.4).
  @IsString()
  @MinLength(MIN_JWT_SIGNING_LENGTH)
  JWT_ACCESS_SECRET!: string;

  // refresh 쪽 서명 값. 개요 §6의 필수 비밀값이라 지금 검증하고, 쓰임은 refresh 회전(M3-03)에서 정한다.
  @IsString()
  @MinLength(MIN_JWT_SIGNING_LENGTH)
  JWT_REFRESH_SECRET!: string;

  @IsString()
  @IsNotEmpty()
  GITHUB_CLIENT_ID!: string;

  @IsString()
  @IsNotEmpty()
  GITHUB_CLIENT_SECRET!: string;

  @IsHttpUrl()
  GITHUB_CALLBACK_URL!: string;

  // 허용 목록: 관리자 GitHub 숫자 ID. login(사용자명)은 바뀔 수 있어 쓰지 않는다(접근 통제 04 §1.2).
  @IsString()
  @Matches(POSITIVE_INTEGER_STRING, { message: '$property must be a positive integer string' })
  ADMIN_GITHUB_ID!: string;

  // 캐시 갱신(M3-04 규약 8). 둘 다 필수이고 기본값이 없다. 프론트 /internal/revalidate가 같은 비밀값을 검증한다.
  @IsHttpUrl()
  WEB_REVALIDATE_URL!: string;

  // 요청 헤더로 보내는 공유 비밀값. 메시지에는 이름만 담는다(개요 §6-b).
  @IsString()
  @MinLength(MIN_REVALIDATE_SECRET_LENGTH)
  REVALIDATE_SECRET!: string;

  // 미디어 저장소 종류(MD1-04). 생략하면 local(백엔드 §5.5 "기본"). 잘못된 값은 부팅 실패.
  @IsIn(MEDIA_STORAGE_KINDS)
  MEDIA_STORAGE: MediaStorageKind = 'local';

  // 미디어 업로드(M3-08 규약 1). 기본값이 없다.
  // 저장 폴더. local 저장소일 때만 필요하다. 절대·상대 경로 모두 받는다(상대 경로는 실행 폴더 기준).
  @ValidateIf((env: AppEnv) => env.MEDIA_STORAGE === 'local')
  @IsString()
  @IsNotEmpty()
  UPLOAD_DIR!: string;

  // 공개 URL의 앞부분(예: /uploads). 끝의 '/'는 정규화한다.
  @Transform(trimTrailingSlashes)
  @IsString()
  @IsNotEmpty()
  PUBLIC_UPLOAD_BASE_URL!: string;

  // S3 저장소(MD1-05). s3일 때만 필요하고 기본값이 없다. 운영 플랫폼(Garage, 개요 D7·§6-a)이 넣는다.
  // 플랫폼이 주는 S3_PUBLIC_ENDPOINT·S3_MAX_UPLOAD_MIB는 쓰지 않는다: 파일은 backend를 거쳐 나가고(공개 URL 없음),
  // 업로드 한도는 앱 한도(10MB)가 더 작다.
  @ValidateIf(isS3Storage)
  @IsHttpUrl()
  S3_ENDPOINT?: string;

  @ValidateIf(isS3Storage)
  @IsString()
  @IsNotEmpty()
  S3_REGION?: string;

  @ValidateIf(isS3Storage)
  @IsString()
  @IsNotEmpty()
  S3_BUCKET?: string;

  // 쓰기·삭제용 키와 읽기 전용 키는 플랫폼이 따로 준다. 메시지에는 이름만 담는다(개요 §6-b).
  @ValidateIf(isS3Storage)
  @IsString()
  @IsNotEmpty()
  S3_RW_ACCESS_KEY_ID?: string;

  @ValidateIf(isS3Storage)
  @IsString()
  @IsNotEmpty()
  S3_RW_SECRET_ACCESS_KEY?: string;

  @ValidateIf(isS3Storage)
  @IsString()
  @IsNotEmpty()
  S3_RO_ACCESS_KEY_ID?: string;

  @ValidateIf(isS3Storage)
  @IsString()
  @IsNotEmpty()
  S3_RO_SECRET_ACCESS_KEY?: string;

  // 조회수·좋아요 기능 스위치(개요 D18). 생략하면 꺼짐이고, 꺼져 있으면 관련 API가 404다.
  @Transform(toBoolean)
  @IsBoolean()
  FEATURE_REACTIONS: boolean = false;

  // 조회수 중복 판정 해시에 섞는 비밀값. 기능을 켰을 때만 필요하다. 메시지에는 이름만 담는다(개요 §6-b).
  @ValidateIf((env: AppEnv) => env.FEATURE_REACTIONS === true)
  @IsString()
  @MinLength(MIN_VISITOR_HASH_SALT_LENGTH)
  VISITOR_HASH_SALT?: string;
}

// 기본값을 채우지 않는다: 없거나 틀리면 부팅을 실패시킨다.
// 메시지에는 변수 이름과 규칙만 담고 입력값은 담지 않는다(민감 정보 유출 방지).
export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const env = plainToInstance(AppEnv, raw);
  const errors = validateSync(env);
  if (errors.length === 0) return env;

  const problems = errors.map((error) => Object.values(error.constraints ?? {}).join(', '));
  throw new Error(`환경변수가 올바르지 않습니다: ${problems.join('; ')}`);
}
