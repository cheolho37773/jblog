import Link from 'next/link';

// 관리자 홈 (지시서 M3-10 규약 10). OAuth 콜백이 도착하는 곳이다. 대시보드는 M5에서 더한다.
export default function AdminHomePage() {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-h1 text-strong">관리자</h1>
      <p className="text-b4 text-body">
        <Link href="/admin/settings/security" className="text-primary-text underline">
          보안 설정
        </Link>
        에서 로그인 기록과 활성 세션을 확인할 수 있습니다.
      </p>
    </section>
  );
}
