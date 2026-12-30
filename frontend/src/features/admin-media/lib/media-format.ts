import type { MediaListItem, MediaUsage } from '@/lib/media/media-api';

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

const OWNER_LABELS: Record<Exclude<MediaUsage['ownerType'], 'post'>, string> = {
  post_draft: '글 작업본',
  project: '프로젝트',
  experience: '경력',
  profile: '프로필',
};

/** 사용처를 한 줄 문구로 쓴다. 글만 관리자 글 편집 화면으로 이어진다(나머지는 M4). */
export function usageLabel(usage: MediaUsage): { text: string; href?: string } {
  if (usage.ownerType === 'post') {
    return { text: `글 #${usage.ownerId}`, href: `/admin/posts/${usage.ownerId}` };
  }
  return { text: OWNER_LABELS[usage.ownerType] };
}

type MetaSource = Pick<MediaListItem, 'width' | 'height' | 'sizeBytes'>;

/** "가로 × 세로 · 크기". 문서처럼 가로·세로가 없으면 크기만 쓴다. */
export function sizeSummary({ width, height, sizeBytes }: MetaSource): string {
  const bytes = formatBytes(sizeBytes);
  if (width === null || height === null) return bytes;
  return `${width} × ${height} · ${bytes}`;
}
