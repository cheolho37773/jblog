import { HttpStatus, Injectable, type PipeTransform } from '@nestjs/common';
import type { SiteMenuKey } from '../../generated/prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ERROR_CODES } from '../../common/errors/error-codes';
import { isSiteMenuKey } from './dto/site-menu.dto';

export function siteMenuNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    ERROR_CODES.SITE_MENU_NOT_FOUND,
    'Site menu not found',
  );
}

// 경로의 key는 enum 값과 정확히 같아야 한다. 400이 아니라 404로 답하고(§5.1-c), 본문 검사보다 먼저 돈다.
@Injectable()
export class SiteMenuKeyPipe implements PipeTransform<string, SiteMenuKey> {
  transform(value: string): SiteMenuKey {
    if (!isSiteMenuKey(value)) throw siteMenuNotFound();
    return value;
  }
}
