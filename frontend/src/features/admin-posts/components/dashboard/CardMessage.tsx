const LOADING_MESSAGE = '불러오고 있습니다…';
const FAILED_MESSAGE = '불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';

export function CardLoading() {
  return (
    <p role="status" aria-live="polite" className="text-b5 text-muted">
      {LOADING_MESSAGE}
    </p>
  );
}

/** 로그인이 끊긴 실패면 로그인 화면으로 이동하는 중이라 아무것도 알리지 않는다. */
export function CardFailure({ signedOut }: { signedOut: boolean }) {
  if (signedOut) return null;
  return (
    <p role="alert" className="text-b5 text-danger">
      {FAILED_MESSAGE}
    </p>
  );
}
