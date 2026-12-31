import type { MediaListItem } from '@/lib/media/media-api';

const KB = 1024;
const MB = KB * KB;

const oneDecimal = (value: number) => value.toFixed(1);

/** 파일 크기를 사람이 읽는 단위로 쓴다(소수 첫째 자리 반올림). */
export function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  // 1048575 B처럼 KB로 반올림하면 1024.0이 되는 값은 "1024.0 KB" 대신 MB로 보인다.
  if (Number(oneDecimal(bytes / KB)) < KB) return `${oneDecimal(bytes / KB)} KB`;
  return `${oneDecimal(bytes / MB)} MB`;
}

type MetaSource = Pick<MediaListItem, 'width' | 'height' | 'sizeBytes'>;

/** "가로 × 세로 · 크기". 문서처럼 가로·세로가 없으면 크기만 쓴다. */
export function sizeSummary({ width, height, sizeBytes }: MetaSource): string {
  const bytes = formatBytes(sizeBytes);
  if (width === null || height === null) return bytes;
  return `${width} × ${height} · ${bytes}`;
}
