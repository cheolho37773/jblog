import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { DEFAULT_SHARE_IMAGE } from '@/lib/metadata/share-metadata';
import { keepDrawableText, readWoffCodePoints } from './font-coverage';
import { PostShareImage } from './PostShareImage';

const FONT_NAME = 'Pretendard';

// 실행 위치는 개발·운영(standalone) 모두 frontend/다. Next가 이 경로 표현을 보고 파일을 운영 산출물에 넣는다.
const readAsset = (fileName: string) =>
  readFile(path.join(process.cwd(), 'src/assets/share-image', fileName));

async function loadAssets() {
  const [bold, medium, logo] = await Promise.all([
    readAsset('Pretendard-Bold.woff'),
    readAsset('Pretendard-Medium.woff'),
    readAsset('logo.png'),
  ]);
  return {
    fonts: [
      { name: FONT_NAME, data: bold, weight: 700 as const, style: 'normal' as const },
      { name: FONT_NAME, data: medium, weight: 500 as const, style: 'normal' as const },
    ],
    titleCodePoints: readWoffCodePoints(bold),
    categoryCodePoints: readWoffCodePoints(medium),
    logoSrc: `data:image/png;base64,${logo.toString('base64')}`,
  };
}

let assets: ReturnType<typeof loadAssets> | undefined;

/** 글꼴(2MB 남짓)은 처음 그릴 때 한 번만 읽는다. 실패는 남기지 않아 다음 요청이 다시 읽는다. */
function loadAssetsOnce() {
  assets ??= loadAssets().catch((error: unknown) => {
    assets = undefined;
    throw error;
  });
  return assets;
}

type ShareImageText = { title: string; categoryName: string | null };

/** 글별 공유 이미지(PNG) 응답. 제목에 그릴 수 있는 글자가 하나도 없으면 null이다. */
export async function renderPostShareImage(text: ShareImageText): Promise<Response | null> {
  const { fonts, titleCodePoints, categoryCodePoints, logoSrc } = await loadAssetsOnce();
  const title = keepDrawableText(text.title, titleCodePoints);
  if (!title) return null;

  return new ImageResponse(
    <PostShareImage
      title={title}
      categoryName={keepDrawableText(text.categoryName ?? '', categoryCodePoints)}
      logoSrc={logoSrc}
    />,
    {
      width: DEFAULT_SHARE_IMAGE.width,
      height: DEFAULT_SHARE_IMAGE.height,
      fonts,
      // next/og 기본값은 1년 저장이다. 글을 비공개로 바꾸면 그림도 바로 404가 되어야 한다.
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
