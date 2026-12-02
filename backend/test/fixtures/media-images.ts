// 미디어 테스트(M3-08)용 파일 만들기·검사. 이미지는 코드로 만든다.
// sharp 는 M3-08 구현 단계에서 의존성에 추가된다. 그 전에는 loadSharp() 가 던져 sharp 가 필요한 테스트가
// "Cannot find module 'sharp'" 로 실패한다(구현 없음의 일부). GIF·PDF·가짜 파일은 sharp 없이 만든다.
import { deflateSync } from 'node:zlib';

export const MEGABYTE = 1024 * 1024;
/** 규약 3: 10MB 는 허용, 1바이트라도 넘으면 413. */
export const MAX_UPLOAD_BYTES = 10 * MEGABYTE;
export const MAX_LONG_SIDE = 2000;

export interface SharpMetadata {
  format?: string;
  width?: number;
  height?: number;
  orientation?: number;
  exif?: Buffer;
  xmp?: Buffer;
  icc?: Buffer;
}
interface SharpPipeline {
  rotate(): SharpPipeline;
  jpeg(options?: Record<string, unknown>): SharpPipeline;
  png(options?: Record<string, unknown>): SharpPipeline;
  webp(options?: Record<string, unknown>): SharpPipeline;
  withMetadata(options?: Record<string, unknown>): SharpPipeline;
  raw(): SharpPipeline;
  gif(options?: Record<string, unknown>): SharpPipeline;
  removeAlpha(): SharpPipeline;
  toBuffer(): Promise<Buffer>;
  metadata(): Promise<SharpMetadata>;
}
type SharpFactory = (input?: unknown, options?: Record<string, unknown>) => SharpPipeline;

export function loadSharp(): SharpFactory {
  /* eslint-disable-next-line @typescript-eslint/no-require-imports -- 아직 설치되지 않은 의존성을 늦게 불러온다 */
  const loaded = require('sharp') as SharpFactory | { default: SharpFactory };
  return typeof loaded === 'function' ? loaded : loaded.default;
}

export type ImageFormat = 'jpeg' | 'png' | 'webp';

export interface Corner {
  x: number;
  y: number;
}

const WHITE = 255;
const CORNER_BLOCK = 20;

/** 채널 3개(RGB) 원시 픽셀: 전부 흰색이고 왼쪽 위 모서리 블록만 초록이다(방향 확인용 표시). */
function rawPixelsWithGreenCorner(width: number, height: number): Buffer {
  const channels = 3;
  const pixels = Buffer.alloc(width * height * channels, WHITE);
  for (let y = 0; y < Math.min(CORNER_BLOCK, height); y += 1) {
    for (let x = 0; x < Math.min(CORNER_BLOCK, width); x += 1) {
      const offset = (y * width + x) * channels;
      pixels[offset] = 0;
      pixels[offset + 1] = WHITE;
      pixels[offset + 2] = 0;
    }
  }
  return pixels;
}

export interface MakeImageOptions {
  /** EXIF Orientation 값(1~8). JPEG 에만 적용한다. */
  orientation?: number;
  /** true 면 EXIF 에 GPS 좌표를 넣는다(JPEG). */
  gps?: boolean;
}

export interface ImageSize {
  width: number;
  height: number;
}

/** 지정 형식·크기의 이미지. 왼쪽 위 모서리가 초록이다. */
export async function makeImage(
  format: ImageFormat,
  size: ImageSize,
  options: MakeImageOptions = {},
): Promise<Buffer> {
  const { width, height } = size;
  const sharp = loadSharp();
  const base = sharp(rawPixelsWithGreenCorner(width, height), {
    raw: { width, height, channels: 3 },
  });
  if (format === 'png') return base.png().toBuffer();
  if (format === 'webp') return base.webp({ quality: 90 }).toBuffer();

  const metadata: Record<string, unknown> = {};
  if (options.orientation !== undefined) metadata.orientation = options.orientation;
  if (options.gps) {
    metadata.exif = {
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '37/1 30/1 0/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '127/1 0/1 0/1',
      },
    };
  }
  return base.jpeg({ quality: 95 }).withMetadata(metadata).toBuffer();
}

export async function metadataOf(buffer: Buffer): Promise<SharpMetadata> {
  return loadSharp()(buffer).metadata();
}

/** 지정 지점의 RGB. 방향 확인에 쓴다. */
export async function pixelAt(buffer: Buffer, point: Corner): Promise<[number, number, number]> {
  const channels = 3;
  const sharp = loadSharp();
  const raw = await sharp(buffer).removeAlpha().raw().toBuffer();
  const { width = 0 } = await metadataOf(buffer);
  const offset = (point.y * width + point.x) * channels;
  return [raw[offset] ?? -1, raw[offset + 1] ?? -1, raw[offset + 2] ?? -1];
}

/** 초록(손실 압축을 감안해 G 가 크고 R·B 가 작은 값). */
export function isGreen([red, green, blue]: [number, number, number]): boolean {
  const high = 200;
  const low = 80;
  return green > high && red < low && blue < low;
}
export function isWhite([red, green, blue]: [number, number, number]): boolean {
  const high = 200;
  return red > high && green > high && blue > high;
}

// ---------- sharp 없이 만드는 파일 ----------

/** 1x1 GIF89a(35바이트). 변환하지 않고 원본 그대로 저장되는지 바이트로 비교한다. */
export const GIF_1X1 = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

const PDF_HEAD = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n';
const PDF_TAIL = '\n%%EOF\n';

/** 정확히 totalBytes 바이트인 PDF(주석으로 채운다). 최소 크기보다 작으면 최소 크기. */
export function makePdf(totalBytes?: number): Buffer {
  const minimal = Buffer.from(PDF_HEAD + PDF_TAIL, 'latin1');
  if (totalBytes === undefined || totalBytes <= minimal.length) return minimal;
  const padding = Buffer.alloc(totalBytes - minimal.length, 0x20);
  return Buffer.concat([Buffer.from(PDF_HEAD, 'latin1'), padding, Buffer.from(PDF_TAIL, 'latin1')]);
}

export const TEXT_FILE = Buffer.from('이것은 이미지가 아니라 일반 텍스트입니다.\n', 'utf8');
export const SVG_FILE = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
  'utf8',
);
export const HTML_FILE = Buffer.from('<html><body><script>alert(1)</script></body></html>', 'utf8');

/** BMP(허용 밖 형식). 헤더 14바이트 + DIB 40바이트 + 픽셀 4바이트(1x1, 24비트). */
export function makeBmp(): Buffer {
  const header = Buffer.alloc(14 + 40 + 4);
  header.write('BM', 0, 'latin1');
  header.writeUInt32LE(header.length, 2);
  header.writeUInt32LE(14 + 40, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(1, 18);
  header.writeInt32LE(1, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  return header;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, payload: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), payload]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * 헤더(IHDR)는 정상인데 픽셀 데이터가 없는/모자란 PNG. 매직바이트는 PNG 지만 디코딩할 수 없다.
 * 큰 width·height 를 주면 sharp 의 픽셀 한도 초과 케이스가 된다. 실제로 큰 메모리를 쓰지 않는다.
 */
export function makeUndecodablePng(width = 1, height = 1): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 비트 깊이
  header[9] = 2; // RGB
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.from([0]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const GIF_DESCRIPTOR_TAIL_OFFSET = 10;

/**
 * 헤더·크기는 읽히는데 프레임(LZW) 데이터가 손상돼 픽셀 디코딩이 실패하는 64x64 GIF(Codex r1).
 * 정상 GIF 를 sharp 로 만든 뒤 마지막 이미지 설명자 뒤쪽 데이터 몇 바이트를 바꾼다.
 */
export async function makeCorruptFrameGif(): Promise<Buffer> {
  const size = 64;
  const channels = 3;
  const pixels = Buffer.alloc(size * size * channels);
  for (let index = 0; index < pixels.length; index += 1) pixels[index] = (index * 37) % 251;
  const sharp = loadSharp();
  const valid = await sharp(pixels, { raw: { width: size, height: size, channels } })
    .gif()
    .toBuffer();
  const imageDescriptor = valid.lastIndexOf(0x2c, valid.length - GIF_DESCRIPTOR_TAIL_OFFSET);
  const corrupt = Buffer.from(valid);
  const dataStart = imageDescriptor + GIF_DESCRIPTOR_TAIL_OFFSET;
  corrupt[dataStart + 5] = 0xff;
  corrupt[dataStart + 6] = 0xff;
  corrupt[dataStart + 7] = 0xfe;
  return corrupt;
}
