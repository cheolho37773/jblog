/** 프로젝트 절대 주소. 문자열을 이어 붙이면 사이트 주소 끝에 `/`가 있을 때 `//projects/…`가 되어 `new URL`을 쓴다. */
export function projectAbsoluteUrl(slug: string, siteUrl: string): string {
  return new URL(`/projects/${slug}`, siteUrl).toString();
}
