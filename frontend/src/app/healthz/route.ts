// 플랫폼 startup·readiness·liveness probe 전용(프론트 §4). backend를 호출하지 않는다 —
// backend가 내려가도 frontend가 재시작되지 않게 프로세스가 살아 있음만 알린다.
// proxy.ts matcher(/admin/**) 밖이라 인증 검사를 거치지 않는다.

// 빌드 때 정적 응답으로 굳지 않고 요청마다 실행되게 한다(살아 있는 프로세스가 직접 답해야 의미가 있다).
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export function GET(): Response {
  return Response.json({ status: 'ok' }, { headers: NO_STORE_HEADERS });
}
