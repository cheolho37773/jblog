'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { safeNextPath } from '@/lib/auth/next-path';
import { REFRESH_IN_PROGRESS_WAIT_MS } from '@/lib/auth/refresh-session';
import { loginErrorMessage } from '../lib/login-messages';
import { trySilentRefresh } from '../lib/silent-refresh';
import { LoginBrandPanel } from './LoginBrandPanel';

// 전체 페이지 이동으로 백엔드 OAuth 시작 주소로 간다(쿠키·리다이렉트를 브라우저가 처리).
const GITHUB_LOGIN_HREF = '/api/auth/github';

type LoginPanelProps = {
  /** OAuth 콜백 실패 코드(?error=). 있으면 조용한 refresh를 하지 않는다. */
  errorCode: string | null;
  /** 로그인 뒤 돌아갈 곳(?next=). 검증 전 값이다. */
  nextParam: string | null;
};

type PanelState = 'checking' | 'redirecting' | 'signed-out';

const STATUS_MESSAGES: Record<PanelState, string> = {
  checking: '로그인 상태를 확인하고 있습니다…',
  redirecting: '로그인되어 있습니다. 이동하고 있습니다…',
  'signed-out': '',
};

/** error가 없을 때만 조용한 refresh를 한 번 시도하고, 결과에 따라 이동하거나 로그인 버튼을 보인다. */
function useSilentRefresh(enabled: boolean, nextParam: string | null): PanelState {
  const router = useRouter();
  const [state, setState] = useState<PanelState>(enabled ? 'checking' : 'signed-out');
  // 개발 모드 StrictMode의 이중 effect에서도 refresh는 한 번만 보낸다(회전은 되돌릴 수 없다).
  const startedRef = useRef(false);

  useEffect(() => {
    if (!enabled || startedRef.current) return;
    startedRef.current = true;
    const target = safeNextPath(nextParam);
    let waitTimer: ReturnType<typeof setTimeout> | undefined;

    void trySilentRefresh().then((outcome) => {
      if (outcome === 'signed-out') {
        setState('signed-out');
        return;
      }
      setState('redirecting');
      if (outcome === 'refreshed') {
        router.replace(target);
        return;
      }
      // 다른 탭이 회전 중이다. 새 쿠키가 도착할 시간을 준 뒤 이동한다.
      waitTimer = setTimeout(() => router.replace(target), REFRESH_IN_PROGRESS_WAIT_MS);
    });

    return () => clearTimeout(waitTimer);
  }, [enabled, nextParam, router]);

  return state;
}

export function LoginPanel({ errorCode, nextParam }: LoginPanelProps) {
  const state = useSilentRefresh(errorCode === null, nextParam);
  const errorMessage = errorCode === null ? undefined : loginErrorMessage(errorCode);

  return (
    <main id="main" className="flex flex-1 flex-col tablet:flex-row">
      <LoginBrandPanel />
      {/* 다크의 surface는 왼쪽 면과 같은 색이라 두 면이 구분되지 않아 admin-canvas를 쓴다 (UI §7.9). */}
      <section
        data-testid="login-form"
        aria-labelledby="admin-login-title"
        className="bg-surface dark:bg-admin-canvas flex flex-1 items-center justify-center p-6 tablet:p-8"
      >
        <div className="flex w-full max-w-95 flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 id="admin-login-title" className="text-login-title text-strong">
              관리자 로그인
            </h1>
            <p className="text-b4 text-muted">허용된 GitHub 계정으로만 로그인할 수 있습니다.</p>
          </div>

          <div className="flex flex-col gap-3">
            {errorMessage && (
              <p
                role="alert"
                className="bg-status-danger-bg text-status-danger-text text-b5 rounded-admin-control px-3 py-2"
              >
                {errorMessage}
              </p>
            )}
            {/* 상태 문구가 바뀔 때 읽히도록 영역은 늘 두고, 비어 있을 때는 자리를 차지하지 않게 sr-only로 둔다. */}
            <p
              aria-live="polite"
              className={cn(
                'text-b4 text-body text-left',
                state === 'signed-out' ? 'sr-only' : 'min-h-13.5',
              )}
            >
              {STATUS_MESSAGES[state]}
            </p>
            {state === 'signed-out' && (
              <Button asChild variant="pillSolid" className="h-13.5 w-full rounded-lg">
                <a href={GITHUB_LOGIN_HREF}>
                  <Icon name="github" size={21} />
                  GitHub로 로그인
                </a>
              </Button>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
