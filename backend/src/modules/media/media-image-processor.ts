import sharp from 'sharp';
import { mediaInvalid } from './media-errors';

// 긴 변의 최대 길이. 확대는 하지 않는다(규약 3-a).
const MAX_LONG_SIDE_PX = 2000;
const WEBP_QUALITY = 82;
// 디코딩 전에 거부할 픽셀 수 상한(5천만 화소). 작은 파일이 거대한 이미지로 풀려 메모리를 쓰는 것을 막는다.
const MAX_INPUT_PIXELS = 50_000_000;

export interface ProcessedImage {
  buffer: Buffer;
  width: number;
  height: number;
}

// EXIF 방향을 적용(rotate)하고 줄여서 WebP로 바꾼다. withMetadata를 부르지 않으므로 EXIF·GPS는 남지 않는다.
export async function convertToWebp(original: Buffer): Promise<ProcessedImage> {
  try {
    const { data: webpBytes, info } = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({
        width: MAX_LONG_SIDE_PX,
        height: MAX_LONG_SIDE_PX,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { buffer: webpBytes, width: info.width, height: info.height };
  } catch {
    throw mediaInvalid('Image cannot be decoded');
  }
}

// GIF는 원본을 그대로 저장하므로 변환 결과가 없다. 대신 모든 프레임을 실제로 디코딩해 보고(결과는 버린다)
// 깨진 프레임 데이터를 저장 전에 거부한다. 픽셀 한도는 변환 이미지와 같다.
export async function readImageSize(original: Buffer): Promise<{ width: number; height: number }> {
  try {
    const { width, height } = await sharp(original, {
      limitInputPixels: MAX_INPUT_PIXELS,
    }).metadata();
    if (width === undefined || height === undefined) throw new Error('missing size');
    await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS, animated: true }).raw().toBuffer();
    return { width, height };
  } catch {
    throw mediaInvalid('Image cannot be decoded');
  }
}
