import type { Request } from 'express';

/** cookie-parser가 채운 요청 쿠키 하나. 없거나 문자열이 아니면 undefined. */
export function readCookie(request: Request, name: string): string | undefined {
  const cookies = request.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' ? value : undefined;
}
