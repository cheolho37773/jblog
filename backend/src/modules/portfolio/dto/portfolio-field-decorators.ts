import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateBy,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';
import { SLUG_PATTERN } from '../../admin-posts/dto/admin-post-requests.dto';

// 포트폴리오 요청 DTO가 같은 규칙을 반복하지 않도록 필드 데코레이터로 모았다(M4-01 계약 C1~C6).
// 각 데코레이터는 Swagger 문서와 class-validator 검증을 함께 붙여 둘이 어긋나지 않게 한다.

export const URL_MAX_LENGTH = 500;
export const SLUG_MAX_LENGTH = 100;

const UPLOAD_PATH_PATTERN = /^\/uploads\/\S+$/;
// 스킴 바로 뒤에 호스트 글자가 와야 한다. URL 파서는 `http:///x`를 `http://x/`로 고쳐 받아들이므로 미리 거른다.
const ABSOLUTE_URL_SHAPE = /^https?:\/\/[^\s/?#]\S*$/;
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface FieldOptions {
  /** 요청에서 보내지 않아도 된다. 보내면 null이 아니어야 한다(nullable이 아닐 때). */
  optional?: boolean;
  /** null로 비울 수 있다. 비울 수 있는 필드는 항상 선택이다. */
  nullable?: boolean;
  /** nullable이어도 생략은 안 된다(전체 교체 요청에서 "비움"을 생략과 구분한다). */
  required?: boolean;
  description?: string;
  example?: string;
}

const isNotNull = (_object: object, value: unknown): boolean => value !== null;
const isSent = (_object: object, value: unknown): boolean => value !== undefined;

// 앞뒤 공백을 제거한 뒤 검사한다(C4). 문자열이 아니면 그대로 두어 검증이 거절한다.
export function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

// 필수 / 선택(null 불가) / 선택(null 허용)에 맞는 "검사를 건너뛰는 조건"을 붙인다.
function presenceRule(options: FieldOptions): PropertyDecorator {
  if (options.nullable && options.required) return ValidateIf(isNotNull);
  if (options.nullable) return IsOptional();
  if (options.optional) return ValidateIf(isSent);
  return () => undefined;
}

function documented(options: FieldOptions, schema: Record<string, unknown>): PropertyDecorator {
  const isRequired = options.required ?? (!options.optional && !options.nullable);
  return ApiProperty({
    ...schema,
    ...(options.nullable ? { nullable: true } : {}),
    required: isRequired,
    description: options.description,
    example: options.example,
  });
}

export function TextField(
  range: { min?: number; max: number; pattern?: RegExp },
  options: FieldOptions = {},
): PropertyDecorator {
  const min = range.min ?? 0;
  return applyDecorators(
    documented(options, {
      type: String,
      maxLength: range.max,
      ...(range.min === undefined ? {} : { minLength: range.min }),
      ...(range.pattern ? { pattern: range.pattern.source } : {}),
    }),
    presenceRule(options),
    Transform(trimString),
    IsString(),
    Length(min, range.max),
    ...(range.pattern ? [Matches(range.pattern)] : []),
  );
}

export function SlugField(options: FieldOptions = {}): PropertyDecorator {
  return applyDecorators(
    documented(options, {
      type: String,
      pattern: SLUG_PATTERN.source,
      minLength: 1,
      maxLength: SLUG_MAX_LENGTH,
    }),
    presenceRule(options),
    Transform(trimString),
    IsString(),
    Length(1, SLUG_MAX_LENGTH),
    Matches(SLUG_PATTERN),
  );
}

// http(s) 스킴과 비어 있지 않은 호스트를 가진 절대 URL인지 본다(`https://?` 같은 값을 거른다).
function isHttpUrl(value: string): boolean {
  if (!ABSOLUTE_URL_SHAPE.test(value)) return false;
  try {
    const url = new URL(value);
    return ALLOWED_PROTOCOLS.has(url.protocol) && url.hostname !== '';
  } catch {
    return false;
  }
}

function isAllowedUrl(kind: 'media' | 'link', value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (kind === 'media' && UPLOAD_PATH_PATTERN.test(value)) return true;
  return isHttpUrl(value);
}

export function UrlField(kind: 'media' | 'link', options: FieldOptions = {}): PropertyDecorator {
  return applyDecorators(
    documented(options, { type: String, maxLength: URL_MAX_LENGTH }),
    presenceRule(options),
    Transform(trimString),
    IsString(),
    MaxLength(URL_MAX_LENGTH),
    ValidateBy({
      name: 'isPortfolioUrl',
      constraints: [kind],
      validator: {
        validate: (value: unknown) => isAllowedUrl(kind, value),
        defaultMessage: () =>
          kind === 'media'
            ? '$property must be an http(s) URL or an /uploads/ path'
            : '$property must be an http(s) URL',
      },
    }),
  );
}

// 2025-02-30처럼 형식만 맞고 달력에 없는 날짜를 거른다.
function isCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

// 둘 다 YYYY-MM-DD라 문자열 비교가 날짜 비교와 같다. 상대 날짜가 없거나 비어 있으면 비교하지 않는다.
function isNotBefore(value: unknown, args: ValidationArguments): boolean {
  const [otherProperty] = args.constraints as [string];
  const other = (args.object as Record<string, unknown>)[otherProperty];
  if (typeof value !== 'string' || typeof other !== 'string') return true;
  return value >= other;
}

export function DateField(options: FieldOptions & { notBefore?: string } = {}): PropertyDecorator {
  const decorators = [
    documented(options, { type: String, format: 'date' }),
    presenceRule(options),
    ValidateBy({
      name: 'isCalendarDate',
      validator: {
        validate: isCalendarDate,
        defaultMessage: () => '$property must be a valid date (YYYY-MM-DD)',
      },
    }),
  ];
  if (options.notBefore) {
    decorators.push(
      ValidateBy({
        name: 'isNotBefore',
        constraints: [options.notBefore],
        validator: {
          validate: isNotBefore,
          defaultMessage: (args) =>
            `$property must not be before ${String(args?.constraints[0] ?? '')}`,
        },
      }),
    );
  }
  return applyDecorators(...decorators);
}

export function BooleanField(
  options: FieldOptions & { defaultValue?: boolean } = {},
): PropertyDecorator {
  return applyDecorators(
    documented(options, { type: Boolean, default: options.defaultValue }),
    presenceRule(options),
    IsBoolean(),
  );
}
