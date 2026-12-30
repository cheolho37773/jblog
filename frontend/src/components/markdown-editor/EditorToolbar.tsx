import {
  Bold,
  Code,
  Heading2,
  Heading3,
  GalleryHorizontal,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  Quote,
  Table,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import type { ImageLayout, MarkdownCommand } from '@/lib/markdown-editor/markdown-commands';
import { ImageLayoutPanel } from './ImageLayoutPanel';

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
    { command: 'gallery', label: '갤러리', Icon: GalleryHorizontal },
  ];

const ICON_SIZE = 18;
const LAYOUT_BUTTON_LABEL = '이미지 배치';
const BUTTON_CLASS =
  'text-body hover:bg-admin-active hover:text-primary-text rounded-admin-control flex size-11 items-center justify-center disabled:cursor-not-allowed disabled:opacity-50';

export function EditorToolbar({
  onCommand,
  onApplyImageLayout,
  disabled,
}: {
  onCommand: (command: MarkdownCommand) => void;
  /** [이미지 배치] 패널의 [적용]. 본문을 바꾸고 포커스를 본문 입력으로 돌리는 일은 호출하는 쪽이 한다. */
  onApplyImageLayout: (layout: ImageLayout) => void;
  disabled?: boolean;
}) {
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layoutButtonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // 편집이 잠기거나 미리보기로 바뀌면 열려 있던 패널을 닫는다(렌더 중 상태 보정).
  if (disabled && layoutOpen) setLayoutOpen(false);

  // [취소]·Esc: 본문은 그대로 두고 닫은 뒤 포커스를 버튼으로 돌린다.
  const cancelLayout = useCallback(() => {
    setLayoutOpen(false);
    layoutButtonRef.current?.focus();
  }, []);

  function applyLayout(layout: ImageLayout) {
    setLayoutOpen(false);
    onApplyImageLayout(layout);
  }

  return (
    <div role="toolbar" aria-label="Markdown 서식" className="relative flex flex-wrap py-1">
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
          className={BUTTON_CLASS}
        >
          <Icon aria-hidden="true" size={ICON_SIZE} />
        </button>
      ))}
      <button
        ref={layoutButtonRef}
        type="button"
        aria-label={LAYOUT_BUTTON_LABEL}
        title={LAYOUT_BUTTON_LABEL}
        aria-expanded={layoutOpen}
        aria-controls={layoutOpen ? panelId : undefined}
        disabled={disabled}
        onClick={() => setLayoutOpen((open) => !open)}
        className={BUTTON_CLASS}
      >
        <ImagePlus aria-hidden="true" size={ICON_SIZE} />
      </button>
      {layoutOpen && (
        <ImageLayoutPanel id={panelId} onApply={applyLayout} onCancel={cancelLayout} />
      )}
    </div>
  );
}
