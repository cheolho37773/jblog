import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsUUID, Matches, Min } from 'class-validator';

// 글 ID 같은 정수 ID 경로 파라미터.
export class IntIdParamDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id!: number;
}

// 미디어·refresh 토큰처럼 uuid를 쓰는 경로 파라미터.
export class UuidIdParamDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;
}

// BigInt ID는 JSON에서 문자열로 주고받는다. 정수 문자열만 받는다.
export class BigIntIdParamDto {
  @ApiProperty({ type: String, pattern: '^[0-9]+$', example: '1' })
  @Matches(/^[0-9]+$/)
  id!: string;
}
