import { PickType } from '@nestjs/swagger';
import { UploadMediaDto } from './media.dto';

// 업로드 요청에서 파이프가 검증하는 본문 필드(kind)만 담는다. 문서용 UploadMediaDto의 file은 multer가 읽는
// 필드라 검증 대상이 아닌데, 클래스 필드가 undefined로 정의돼 forbidNonWhitelisted에 걸리므로 따로 둔다.
export class UploadMediaFieldsDto extends PickType(UploadMediaDto, ['kind'] as const) {}
