// 화면 보안 헤더 (프론트 기획 §9, M5-03). next.config.ts의 headers()가 쓴다.
// 스크립트를 제한하는 CSP는 넣지 않는다(개발자 결정, M5 계획 결정 3).
export const SECURITY_HEADERS = [
  // 다른 사이트가 이 화면을 틀 안에 띄워 누르게 속이는 것을 막는다. 둘은 같은 뜻이고 X-Frame-Options는 옛 브라우저용이다.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
  // 브라우저가 Content-Type과 다르게 파일 형식을 추측하지 못하게 한다.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // 다른 사이트로 이동할 때 전체 주소 대신 사이트 주소만 보낸다.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

// /api·/uploads 응답의 헤더는 백엔드가 정한다. 개발 서버는 이 경로를 백엔드로 넘기므로 덮지 않게 뺀다.
export const SECURITY_HEADERS_SOURCE = '/((?!(?:api|uploads)(?:/|$)).*)';
