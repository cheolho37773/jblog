import { IsInt, Max, Min, ValidateIf } from 'class-validator';

export const FAILED_EVENT_DEFAULT_COUNT = 1;
export const FAILED_EVENT_MAX_COUNT = 20;

export class CreateFailedEventsDto {
  // IsOptional 은 null 도 통과시키므로, 생략(undefined)일 때만 검사를 건너뛴다.
  @ValidateIf((_dto, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(FAILED_EVENT_MAX_COUNT)
  count?: number;
}
