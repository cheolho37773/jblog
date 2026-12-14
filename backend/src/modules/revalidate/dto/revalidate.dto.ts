import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { AdminPageQueryDto } from '../../../common/dto/admin-page-query.dto';

// Prisma RevalidateEventStatus와 같은 값
export const REVALIDATE_EVENT_STATUSES = ['PENDING', 'DONE', 'FAILED'] as const;
export type RevalidateEventStatusValue = (typeof REVALIDATE_EVENT_STATUSES)[number];

export class RevalidateEventListQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: REVALIDATE_EVENT_STATUSES })
  @IsOptional()
  @IsIn(REVALIDATE_EVENT_STATUSES)
  status?: RevalidateEventStatusValue;
}

export class RevalidateEventDto {
  @ApiProperty({ type: String, example: '1', description: 'BigInt ID는 문자열' })
  id!: string;

  @ApiProperty({ type: [String], example: ['posts', 'post:my-slug'] })
  tags!: string[];

  @ApiProperty({ example: 'post.publish' })
  reason!: string;

  @ApiProperty({ enum: REVALIDATE_EVENT_STATUSES })
  status!: RevalidateEventStatusValue;

  @ApiProperty({ type: 'integer' })
  attempts!: number;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;

  @ApiProperty({ format: 'date-time' })
  nextAttemptAt!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  processedAt!: string | null;
}

export class RevalidateEventListResponseDto {
  @ApiProperty({ type: [RevalidateEventDto] })
  items!: RevalidateEventDto[];

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', example: 20 })
  size!: number;

  @ApiProperty({ type: 'integer', example: 0 })
  totalItems!: number;

  @ApiProperty({ type: 'integer', example: 0 })
  totalPages!: number;
}
