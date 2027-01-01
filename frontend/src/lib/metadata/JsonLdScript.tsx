/**
 * `<script type="application/ld+json">` 안에 넣을 문자열.
 * 제목 같은 값에 `</script>`가 있어도 스크립트를 닫지 못하게 `<`를 JSON 이스케이프(\u003c)로 바꾼다. 파싱 결과는 같다.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

/** 구조화 데이터 하나. 서버에서만 그린다. */
export function JsonLdScript({ value }: { value: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      // serializeJsonLd가 `<`를 이스케이프해 값이 스크립트를 닫지 못한다.
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(value) }}
    />
  );
}
