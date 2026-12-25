import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { VALIDATION_FAILED_CODE } from '../../common/errors/validation-failed';
import type { AdminExperienceDto, AdminTechStackDto } from './dto/portfolio-response.dto';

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

// 저장될 최종 날짜로 검사한 결과(규약 E3). DTO 검사는 요청에 둘 다 있을 때만 볼 수 있어 서비스가 한 번 더 본다.
export function experienceDatesReversed(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    VALIDATION_FAILED_CODE,
    'endedOn must not be before startedOn',
  );
}
