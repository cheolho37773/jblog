import { expect, test } from '@playwright/test';
import { adminScreens } from '../helpers/admin';
import { THEMES } from '../helpers/theme';
import { openForCapture, VISUAL_WIDTHS } from '../helpers/visual';

// M3-13b 규약 3·4: 관리자 화면 5개 x 5폭 x Light/Dark = 50장. 기준 이미지는 Linux 컨테이너에서만 만든다(CI 수동 실행 작업).
// 테스트 이름에 모두 `관리자`가 들어가 `--grep 관리자`로 이 파일만 고를 수 있다.
//
// 결정성(캡처가 실행마다·재시도·병렬 워커에서도 같다):
// - 글 목록: 픽스처 고정 행(ADMIN_LIST_ROWS) 첫 페이지. 시험 글이 목록에 섞이지 않는다.
// - 에디터: 제목·본문을 고정한 발행 글(작업본 없음). 주소(slug)에 글 번호가 들어가 그 줄만 마스크한다.
//   저장 시각("저장됨 · hh:mm")·"마지막 저장" 문구는 저장·작업본이 있어야 생기므로 처음 상태에는 없다(open에서 부재를 확인한다).
// - 미디어: 목록이 비어 있을 때만 고정 이름으로 한 번 채운다(serial). 재시도해도 같은 목록·같은 이미지 주소.
// - 보안 설정·글 목록의 날짜: 서버가 준 고정 ISO 시각을 한국 시각으로 포맷한다. 현재 시각을 읽지 않는다.
// 마스크 색은 고정이라 캡처마다 같다(디자인 토큰 대상 아님).
const MASK_COLOR = '#ff00ff';

for (const screen of adminScreens('visual')) {
  test.describe(`관리자 ${screen.name}`, () => {
    // 미디어는 공유 서버 상태를 채우므로 한 워커에서 순서대로 돈다.
    if (screen.key === 'media') test.describe.configure({ mode: 'serial' });

    for (const theme of THEMES) {
      for (const width of VISUAL_WIDTHS) {
        test(`관리자 ${screen.name} ${width}px ${theme} 전체 페이지가 기준 이미지와 같다`, async ({
          page,
          context,
          request,
          baseURL,
        }) => {
          // 테마·폭을 먼저 고정하고(첫 페인트부터), 화면별 준비(로그인 쿠키·시험 데이터·대기)로 연 뒤 이미지·전환까지 기다린다.
          await openForCapture(page, '', {
            width,
            theme,
            open: () => screen.open({ page, context, request, baseURL: baseURL! }),
          });
          await expect(page).toHaveScreenshot(`admin-${screen.key}-${width}-${theme}.png`, {
            fullPage: true,
            mask: screen.masks?.(page) ?? [],
            maskColor: MASK_COLOR,
          });
        });
      }
    }
  });
}
