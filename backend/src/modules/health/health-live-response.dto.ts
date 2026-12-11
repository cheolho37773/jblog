import { ApiProperty } from '@nestjs/swagger';

// GET /api/health/live 200 본문. 프로세스가 요청을 받을 수 있다는 뜻만 담는다.
export class HealthLiveResponseDto {
  @ApiProperty({ example: 'ok' })
  status!: string;
}
