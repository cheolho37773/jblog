import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  Quote,
  Table,
  type LucideIcon,
} from 'lucide-react';
import type { MarkdownCommand } from '../lib/markdown-commands';

// 툴바 (지시서 M3-11 규약 11): H2·H3·굵게·기울임·링크·코드·인용·이미지·표. 텍스트 변환은 applyMarkdownCommand가 한다.
const TOOLBAR_ITEMS: ReadonlyArray<{ command: MarkdownCommand; label: string; Icon: LucideIcon }> =
  [
    { command: 'h2', label: '제목 2', Icon: Heading2 },
    { command: 'h3', label: '제목 3', Icon: Heading3 },
    { command: 'bold', label: '굵게', Icon: Bold },
    { command: 'italic', label: '기울임', Icon: Italic },
    { command: 'link', label: '링크', Icon: LinkIcon },
    { command: 'code', label: '코드', Icon: Code },
    { command: 'quote', label: '인용', Icon: Quote },
    { command: 'image', label: '이미지', Icon: ImageIcon },
    { command: 'table', label: '표', Icon: Table },
  ];

const ICON_SIZE = 18;

export function EditorToolbar({
  onCommand,
  disabled,
}: {
  onCommand: (command: MarkdownCommand) => void;
  disabled?: boolean;
}) {
  return (
    <div role="toolbar" aria-label="Markdown 서식" className="flex flex-wrap gap-1">
      {TOOLBAR_ITEMS.map(({ command, label, Icon }) => (
        <button
          key={command}
          type="button"
          aria-label={label}
          title={label}
          disabled={disabled}
          // 누르는 동안 본문 입력의 포커스·선택을 빼앗지 않는다.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onCommand(command)}
          className="text-body hover:bg-bg-subtle hover:text-primary-text flex size-11 items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon aria-hidden="true" size={ICON_SIZE} />
        </button>
      ))}
    </div>
  );
}
