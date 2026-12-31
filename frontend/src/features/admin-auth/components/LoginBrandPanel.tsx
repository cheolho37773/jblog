import { LogoMark } from '@/components/layout/LogoMark';

/**
 * 로그인 화면의 왼쪽 브랜드 면. 테마와 관계없이 같은 모양이어야 해서
 * data-theme="dark"로 고정한다(LogoMark가 테마 토큰으로 바탕색을 정하기 때문).
 */
export function LoginBrandPanel() {
  return (
    <div
      data-testid="login-brand"
      data-theme="dark"
      className="bg-login-panel text-on-primary relative flex h-65 shrink-0 flex-col justify-between overflow-hidden p-6 tablet:h-auto tablet:w-[46%] tablet:p-11"
    >
      {/* 장식이 글자·로고 아래에 깔리도록 먼저 그리고, 내용에 relative를 준다. */}
      <svg
        data-testid="login-brand-mark"
        aria-hidden="true"
        viewBox="0 0 20 22"
        className="absolute -right-[4%] -bottom-[8%] w-[78%]"
      >
        <path
          d="M10 8.5V16a4.5 4.5 0 0 1-4.5 4.5H4"
          strokeWidth="3.4"
          strokeLinecap="round"
          fill="none"
          className="stroke-login-mark"
        />
        <circle cx="10" cy="3.6" r="2.1" className="fill-login-mark" />
        <rect x="13" y="18.3" width="6.5" height="2.6" rx="1.3" className="fill-primary-strong" />
      </svg>

      <div className="relative flex items-center gap-3">
        <LogoMark size={40} />
        <span className="text-login-logo font-jakarta">jblog</span>
      </div>
      <p className="text-login-brand relative">
        개발자 Jason의
        <br />
        기술 블로그
      </p>
    </div>
  );
}
