import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { VALIDATION_FAILED_CODE } from '../../common/errors/validation-failed';
import type {
  AdminExperienceDto,
  AdminProjectListItemDto,
  AdminTechStackDto,
} from './dto/portfolio-response.dto';

export function profileNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.PROFILE_NOT_FOUND, 'Profile not found');
}

export function techStackNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    ERROR_CODES.TECH_STACK_NOT_FOUND,
    'Tech stack not found',
  );
}

export function techStackNameTaken(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.TECH_STACK_NAME_TAKEN,
    'Tech stack name already in use',
  );
}

export function techStackSlugTaken(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.TECH_STACK_SLUG_TAKEN,
    'Tech stack slug already in use',
  );
}

export function techStackOrderOutdated(items: AdminTechStackDto[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.TECH_STACK_ORDER_OUTDATED,
    'Tech stacks were added or removed; reload and reorder',
  ).withExtras({ items });
}

export function experienceNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    ERROR_CODES.EXPERIENCE_NOT_FOUND,
    'Experience not found',
  );
}

export function experienceOrderOutdated(items: AdminExperienceDto[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.EXPERIENCE_ORDER_OUTDATED,
    'Experiences were added or removed; reload and reorder',
  ).withExtras({ items });
}

// 저장될 최종 날짜로 검사한 결과(경력·프로젝트). DTO 검사는 요청에 둘 다 있을 때만 볼 수 있어 서비스가 한 번 더 본다.
export function datesReversed(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    VALIDATION_FAILED_CODE,
    'endedOn must not be before startedOn',
  );
}

export function projectNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ERROR_CODES.PROJECT_NOT_FOUND, 'Project not found');
}

export function projectSlugTaken(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.PROJECT_SLUG_TAKEN,
    'Project slug already in use',
  );
}

export function projectOrderOutdated(items: AdminProjectListItemDto[]): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    ERROR_CODES.PROJECT_ORDER_OUTDATED,
    'Projects were added or removed; reload and reorder',
  ).withExtras({ items });
}

export function thumbnailRequired(): AppException {
  return new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    ERROR_CODES.THUMBNAIL_REQUIRED,
    'A published project requires a thumbnail',
  );
}

// 형식은 맞지만 존재하지 않는(또는 방금 지워진) 기술스택 id. DTO는 존재 여부를 볼 수 없어 서비스가 검사한다.
export function projectTechStackMissing(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    VALIDATION_FAILED_CODE,
    'techStackIds contains an unknown tech stack',
  );
}

// PROJECT 기술은 Home 로고 줄에 나오지 않으므로 showOnHome을 켤 수 없다(M4-09b 규약 4).
export function projectTechStackNotOnHome(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    VALIDATION_FAILED_CODE,
    'showOnHome must be false for a PROJECT tech stack',
  );
}
