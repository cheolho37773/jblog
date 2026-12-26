const COMING_SOON_MESSAGE = '준비 중입니다.';

/** 아직 만들지 않은 관리자 화면의 자리. 이 화면만의 API 요청은 하지 않는다. */
export function ComingSoon({ title }: { title: string }) {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-h1 text-strong">{title}</h1>
      <p className="text-b4 text-muted">{COMING_SOON_MESSAGE}</p>
    </section>
  );
}
