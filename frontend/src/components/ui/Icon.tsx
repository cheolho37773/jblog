import {
  ArrowUpRight,
  Globe,
  Mail,
  Menu,
  Moon,
  Search,
  Sun,
  X as XMark,
  type LucideIcon,
} from 'lucide-react';
import { siGithub, siInstagram, siX, siYoutube, type SimpleIcon } from 'simple-icons';
import { cn } from '@/lib/cn';

// 쓰는 아이콘만 등록해 번들에 전체 아이콘 세트가 들어가지 않게 한다. 새 아이콘은 여기에 추가한다.
const LUCIDE_ICONS: Record<string, LucideIcon> = {
  'arrow-up-right': ArrowUpRight,
  globe: Globe,
  mail: Mail,
  menu: Menu,
  moon: Moon,
  search: Search,
  sun: Sun,
  x: XMark,
};

const SIMPLE_ICONS: Record<string, SimpleIcon> = {
  github: siGithub,
  instagram: siInstagram,
  // `x`는 닫기(lucide)가 쓰고 있어 소셜 X는 다른 이름으로 둔다
  'social-x': siX,
  youtube: siYoutube,
};

// simple-icons가 상표 문제로 LinkedIn을 빼서 직접 그린다. 24 viewBox 안의 둥근 사각형에 "in"을 뚫은 모양이다.
// 바깥 사각형은 반시계, 글자는 시계 방향으로 그려 겹친 곳이 비도록(nonzero 규칙) 한다.
const LINKEDIN_PATH = [
  'M4 1A3 3 0 0 0 1 4V20A3 3 0 0 0 4 23H20A3 3 0 0 0 23 20V4A3 3 0 0 0 20 1Z',
  // i의 점과 줄기
  'M4.9 6.2a1.8 1.8 0 1 1 3.6 0a1.8 1.8 0 1 1-3.6 0Z',
  'M5.2 9.5h3v9h-3Z',
  // n
  'M10.2 9.5h3v1.3c.6-.9 1.6-1.5 3-1.5c2.4 0 3.2 1.6 3.2 3.9V18.5h-3v-4.6c0-1.1-.3-1.9-1.4-1.9s-1.8.8-1.8 2v4.5h-3Z',
].join('');

const CUSTOM_ICON_PATHS: Record<string, string> = {
  linkedin: LINKEDIN_PATH,
};

type IconProps = {
  /** lucide 이름(예: `search`), simple-icons 슬러그(예: `github`) 또는 직접 그린 아이콘(`linkedin`). 둘 다 있으면 lucide가 우선. */
  name: string;
  /** 있으면 의미 아이콘(이름 제공), 없으면 장식(`aria-hidden`). */
  label?: string;
  size?: number;
  className?: string;
};

export function Icon({ name, label, size = 16, className }: IconProps) {
  const a11yProps = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const };
  const LucideComponent = LUCIDE_ICONS[name];

  if (LucideComponent) {
    return <LucideComponent size={size} className={className} {...a11yProps} />;
  }

  const pathData = SIMPLE_ICONS[name]?.path ?? CUSTOM_ICON_PATHS[name];
  if (!pathData) throw new Error(`등록되지 않은 아이콘: ${name}`);

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      className={cn('shrink-0', className)}
      {...a11yProps}
    >
      <path d={pathData} />
    </svg>
  );
}
