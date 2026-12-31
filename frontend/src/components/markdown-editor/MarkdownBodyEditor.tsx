'use client';

import { useEffect, useState, type RefObject } from 'react';
import { cn } from '@/lib/cn';
import {
  applyImageLayout,
  applyMarkdownCommand,
  type ImageLayout,
  type MarkdownCommand,
} from '@/lib/markdown-editor/markdown-commands';
import { EditorToolbar } from './EditorToolbar';
import { MarkdownPreview } from './MarkdownPreview';
import { MarkdownSourceInput, type MarkdownSourceHandle } from './MarkdownSourceInput';
import type { ImageInsertion } from './use-image-insertion';

// 글 에디터(지시서 M3-11 규약 3~12)에서 뽑은 Markdown 본문 편집기(지시서 M4-10a).
// 도구 모음·보기 전환·입력·미리보기·업로드 실패 안내를 맡고, 제목·저장 등은 쓰는 화면이 맡는다.
// 편집기 상자와 업로드 실패 안내를 조각으로 반환해, 둘 사이 간격은 쓰는 화면의 줄 배치를 따른다.

type PaneMode = 'edit' | 'split' | 'preview';

const VIEW_TABS: ReadonlyArray<{ view: PaneMode; label: string }> = [
  { view: 'edit', label: '편집' },
  { view: 'split', label: '나란히' },
  { view: 'preview', label: '미리보기' },
];

// 태블릿 폭(--breakpoint-tablet) 미만은 두 칸을 나란히 둘 자리가 없어 편집·미리보기만 둔다(규약 11).
const TABLET_QUERY = '(min-width: 768px)';

function useTabletUp(): boolean {
  const [matches, setMatches] = useState(
    () => typeof window.matchMedia !== 'function' || window.matchMedia(TABLET_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(TABLET_QUERY);
    const update = () => setMatches(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return matches;
}

function ViewTabs({
  view,
  tabletUp,
  onSelect,
}: {
  view: PaneMode;
  tabletUp: boolean;
  onSelect: (view: PaneMode) => void;
}) {
  const tabs = tabletUp ? VIEW_TABS : VIEW_TABS.filter((tab) => tab.view !== 'split');
  return (
    <div role="tablist" aria-label="편집 화면" className="flex">
      {tabs.map((tab) => (
        <button
          key={tab.view}
          type="button"
          role="tab"
          aria-selected={view === tab.view}
          onClick={() => onSelect(tab.view)}
          className={cn(
            'text-b5-medium min-h-11 border-b-2 px-3 focus-visible:-outline-offset-2!',
            view === tab.view
              ? 'text-primary-text border-primary-text'
              : 'text-muted hover:text-strong border-transparent',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export type MarkdownBodyEditorProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  locked: boolean;
  sourceRef: RefObject<MarkdownSourceHandle | null>;
  images: ImageInsertion;
};

export function MarkdownBodyEditor({
  label,
  value,
  onChange,
  locked,
  sourceRef,
  images,
}: MarkdownBodyEditorProps) {
  const tabletUp = useTabletUp();
  const [view, setView] = useState<PaneMode>('edit');
  const shownView: PaneMode = view === 'split' && !tabletUp ? 'edit' : view;

  function runCommand(command: MarkdownCommand) {
    const input = sourceRef.current;
    if (!input || locked) return;
    // [이미지]는 빈 틀 대신 이미지 선택 창을 연다(M3-12a 규약 8).
    if (command === 'image') {
      images.openBodyPicker();
      return;
    }
    const { from, to } = input.getSelection();
    const result = applyMarkdownCommand(command, { text: value, from, to });
    input.replace(result.text, result.from, result.to);
    input.focus();
  }

  function runImageLayout(layout: ImageLayout) {
    const input = sourceRef.current;
    if (!input || locked) return;
    const { from, to } = input.getSelection();
    const result = applyImageLayout({ text: value, from, to }, layout);
    input.replace(result.text, result.from, result.to);
    input.focus();
  }

  return (
    <>
      {/* 이미지 배치 패널이 상자 밖으로 나올 수 있어 overflow를 숨기지 않고 모서리는 안쪽 요소에 준다.
          옆 열이 더 길면 상자가 그 높이까지 늘어난다(grow). */}
      <div className="border-admin-line bg-surface laptop:[--editor-min-height:640px] flex min-w-0 grow flex-col rounded-lg border [--editor-min-height:360px]">
        <div className="border-admin-line bg-bg-subtle flex flex-wrap justify-between rounded-t-lg border-b px-2">
          <EditorToolbar
            onCommand={runCommand}
            onApplyImageLayout={runImageLayout}
            disabled={locked || shownView === 'preview'}
          />
          <ViewTabs view={shownView} tabletUp={tabletUp} onSelect={setView} />
        </div>
        <div className={cn('grid grow', shownView === 'split' && 'tablet:grid-cols-2')}>
          {/* 미리보기만 볼 때도 입력은 남겨 두어 실행 취소 기록·선택을 잃지 않는다. */}
          <div className={cn('min-w-0', shownView === 'preview' && 'hidden')}>
            <MarkdownSourceInput
              label={label}
              value={value}
              readOnly={locked}
              onChange={(text) => {
                images.noteText(text);
                onChange(text);
              }}
              inputRef={sourceRef}
              onFiles={images.insertFiles}
            />
          </div>
          {shownView !== 'edit' && (
            <div
              className={cn(
                'min-h-(--editor-min-height) min-w-0 p-5',
                shownView === 'split' && 'border-admin-line border-l',
              )}
            >
              <MarkdownPreview markdown={value} />
            </div>
          )}
        </div>
      </div>
      {/* 입력 영역은 미리보기에서 숨겨지므로, 업로드 실패 안내는 보기 모드와 관계없이 보이는 이 자리에 둔다. */}
      {images.uploadMessage && (
        <p role="alert" className="text-b5 text-danger">
          {images.uploadMessage}
        </p>
      )}
    </>
  );
}
