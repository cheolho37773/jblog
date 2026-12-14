import { HttpException, HttpStatus } from '@nestjs/common';

// 앱이 직접 던지는 예외. 에러 응답의 code를 호출 측이 정한다(백엔드 §4.1).
export class AppException extends HttpException {
  /** 공통 5개 필드 밖의 추가 본문(409의 latest·suggestions 등). 공통 필드를 덮어쓰지 못한다. */
  extras: Readonly<Record<string, unknown>> = {};

  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
  ) {
    super(message, status);
  }

  withExtras(extras: Readonly<Record<string, unknown>>): this {
    this.extras = extras;
    return this;
  }
}
