import { CopyTextButton } from '@/components/protection/CopyTextButton';
import { Container } from '@/components/layout/Container';
import { Icon } from '@/components/ui/Icon';
import type { components } from '@/generated/api-types';
import { SocialLinks } from './SocialLinks';

type ProfileDto = components['schemas']['ProfileDto'];

// 글자 높이(24)를 그대로 두고 눌리는 영역만 위아래로 넓혀 터치 높이 44를 맞춘다 (UI §4.2)
const RESUME_LINK_CLASS =
  "text-b4 text-body hover:text-primary-text relative w-fit after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-['']";

const MAIL_ICON_SIZE = 16;

// 복사 버튼의 눌리는 영역은 테두리 안쪽(높이 30) 기준이라 기본 6px 확장은 42에 그친다. 7px로 넓혀 터치 높이 44를 맞춘다(UI §4.2).
const COPY_BUTTON_TOUCH_CLASS = 'after:-inset-y-1.75';

function EmailRow({ email }: { email: string }) {
  return (
    // 이메일 글자만 복사 방지 예외(.allow-select)다. 주소 복사 버튼은 글자가 아니라서 밖에 두고 줄 옆에 붙인다
    <div className="flex flex-wrap items-start gap-x-4">
      {/* 아이콘은 링크 밖에 둔다: 링크 왼쪽 끝이 글자여야 그 자리에서 드래그로 선택을 시작할 수 있다 */}
      <div className="allow-select flex max-w-full min-w-0 items-center gap-2">
        <Icon name="mail" size={MAIL_ICON_SIZE} className="shrink-0" />
        <a
          href={`mailto:${email}`}
          // 링크는 끌면 주소가 옮겨지고 글자 선택이 시작되지 않는다. 글자를 드래그로 선택·복사할 수 있도록 끌기를 끈다
          draggable={false}
          className="text-b4 text-body hover:text-primary-text flex min-h-11 min-w-0 items-center break-all"
        >
          {email}
        </a>
      </div>
      <div className="flex min-h-11 items-center">
        <CopyTextButton
          text={email}
          label="주소 복사"
          successMessage="주소를 복사했습니다"
          className={COPY_BUTTON_TOUCH_CLASS}
        />
      </div>
    </div>
  );
}

/**
 * About 연락처 (UI §6.5). 배경은 화면 전체 폭이고 안쪽 내용만 Container 폭이다.
 * 섹션 전체를 .allow-select로 감싸지 않는다: 제목·이력서 링크는 복사 방지 그대로여야 한다.
 */
export function ContactSection({
  profile,
}: {
  profile: Pick<ProfileDto, 'email' | 'socialLinks' | 'resumeUrl'>;
}) {
  return (
    // scroll-mt-28: 고정 Navbar(높이 100 + 테두리 1)에 제목이 가리지 않게 한다
    <section id="contact" className="bg-bg-subtle scroll-mt-28 py-16">
      <Container className="flex flex-col items-start gap-6">
        <h2 className="text-h3 text-strong">Contact</h2>
        <EmailRow email={profile.email} />
        {profile.socialLinks.length > 0 && (
          <div className="allow-select">
            <SocialLinks links={profile.socialLinks} variant="plain" />
          </div>
        )}
        {profile.resumeUrl && (
          <a
            href={profile.resumeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={RESUME_LINK_CLASS}
          >
            이력서 다운로드
          </a>
        )}
      </Container>
    </section>
  );
}
