import { ApiProperty } from '@nestjs/swagger';
import { ErrorResponseDto } from '../../../common/errors/error-response.dto';
import { AdminPostDetailDto } from './admin-post-response.dto';

// VERSION_CONFLICT·POST_CHANGED·DRAFT_EXISTS·DRAFT_REPLACED·DRAFT_BASE_OUTDATED·
// POST_PUBLISHED_USE_DRAFT·POST_NOT_PUBLISHED·POST_NOT_SCHEDULED 의 409 본문.
// 충돌 응답에는 서버의 최신 내용을 넣어 클라이언트가 비교·재시도하게 한다(백엔드 §5.1).
export class PostConflictErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: () => AdminPostDetailDto })
  latest!: AdminPostDetailDto;
}

// SLUG_RESERVED 의 409 본문. 쓸 수 있는 대안 slug(-2, -3 …)를 함께 준다.
export class SlugReservedErrorDto extends ErrorResponseDto {
  @ApiProperty({ type: [String], example: ['my-post-2', 'my-post-3'] })
  suggestions!: string[];
}
