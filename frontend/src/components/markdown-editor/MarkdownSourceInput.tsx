'use client';

import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { Annotation, Compartment, EditorState, Prec, Transaction } from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import {
  applyMarkdownCommand,
  type EditState,
  type MarkdownCommand,
} from '@/lib/markdown-editor/markdown-commands';

// Markdown 원문 입력 (지시서 M3-11 규약 11). CodeMirror 6을 감싸는 유일한 지점이다.
// 화면은 value·onChange와 아래 핸들만 쓰고 CodeMirror API를 직접 다루지 않는다(컴포넌트 테스트는 이 모듈을 textarea로 바꾼다).
// 이 모듈은 에디터 화면(동적 import)에서만 불러와 공개 라우트 번들에 들어가지 않는다.

export interface MarkdownSourceHandle {
  getSelection(): { from: number; to: number };
  /** 문서 전체를 text로 바꾸고 선택을 [from, to]로 둔다. 한 트랜잭션이라 실행 취소 한 번에 되돌아간다(판정 2). */
  replace(text: string, from: number, to: number): void;
  /** 포커스를 준다. range가 있으면 선택도 그 범위로 되돌린다(선택 창이 포커스를 가져간 사이 DOM 선택이 사라진다). */
  focus(range?: { from: number; to: number }): void;
}

export interface MarkdownSourceInputProps {
  value: string;
  onChange(value: string): void;
  label: string;
  onSelectionChange?(from: number, to: number): void;
  inputRef?: Ref<MarkdownSourceHandle>;
  /** true면 입력·단축키·replace로 문서를 바꿀 수 없다(발행·폐기 요청 중, 판정 8). */
  readOnly?: boolean;
  /**
   * 파일을 붙여넣거나 끌어 놓았을 때(지시서 M3-12a 규약 10). at은 넣을 위치(붙여넣기=선택 시작, 드롭=놓은 위치).
   * 파일이 있으면 기본 동작(파일을 글자로 읽어 넣기 등)을 막고 부른다. 텍스트만이면 부르지 않는다.
   */
  onFiles?(files: File[], at: number): void;
}

/** 바깥 값(불러오기·복원·폐기)에 맞춘 변경. 사용자 입력이 아니므로 onChange·실행 취소 기록에서 뺀다. */
const externalSync = Annotation.define<boolean>();

// 테마는 디자인 토큰(CSS 변수)과 감싸는 상자가 정한 --editor-min-height만 쓴다. 글꼴·글자 크기·글자색·배경은 감싸는 요소의 유틸리티 클래스를 물려받는다.
const tokenTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'inherit',
    height: '100%',
    borderRadius: 'inherit',
  },
  // 테두리는 감싸는 편집기 상자에 있으므로 포커스 선은 상자 선을 덮지 않게 안쪽에 그린다.
  '&.cm-focused': { outline: '2px solid var(--color-primary)', outlineOffset: '-2px' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit' },
  // 짧은 글이어도 입력 요소가 칸 전체를 채워, 빈 아래쪽을 눌러도 커서가 들어간다.
  '.cm-content': {
    caretColor: 'var(--text-strong)',
    padding: '20px 0',
    minHeight: 'var(--editor-min-height)',
    alignSelf: 'stretch',
  },
  '.cm-line': { padding: '0 20px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text-strong)' },
});

function replaceDocument(view: EditorView, { text, from, to }: EditState) {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: from, head: to },
    scrollIntoView: true,
    userEvent: 'input.format',
  });
}

/** 읽기 전용 설정. 편집 차단(readOnly)과 입력 받기 끄기(editable)를 함께 바꾼다. */
const editLock = (readOnly: boolean) => [
  EditorState.readOnly.of(readOnly),
  EditorView.editable.of(!readOnly),
];

/** 단축키(Cmd/Ctrl+B·I·K)도 툴바와 같은 순수 함수로 바꾼다. 읽기 전용이면 아무것도 하지 않는다. */
function markdownShortcut(command: MarkdownCommand): Command {
  return (view) => {
    if (view.state.readOnly) return true;
    const { from, to } = view.state.selection.main;
    const result = applyMarkdownCommand(command, { text: view.state.doc.toString(), from, to });
    replaceDocument(view, result);
    return true;
  };
}

const shortcutKeymap = Prec.high(
  keymap.of([
    { key: 'Mod-b', run: markdownShortcut('bold') },
    { key: 'Mod-i', run: markdownShortcut('italic') },
    { key: 'Mod-k', run: markdownShortcut('link') },
  ]),
);

type FileEvent = ClipboardEvent | DragEvent;

/** 이벤트가 실은 파일. 텍스트만이면 빈 목록이다. */
function filesOf(event: FileEvent): File[] {
  const transfer = event instanceof ClipboardEvent ? event.clipboardData : event.dataTransfer;
  return Array.from(transfer?.files ?? []);
}

/** 붙여넣기·끌어 놓기로 들어온 파일을 onFiles로 넘긴다. 파일이 없으면 CodeMirror 기본 동작에 맡긴다. */
function fileHandlers(report: (files: File[], at: number) => void) {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const files = filesOf(event);
      if (files.length === 0) return false;
      event.preventDefault();
      report(files, view.state.selection.main.from);
      return true;
    },
    drop(event, view) {
      const files = filesOf(event);
      if (files.length === 0) return false;
      // 막지 않으면 CodeMirror가 파일 내용을 글자로 읽어 본문에 넣는다.
      event.preventDefault();
      const dropped = view.posAtCoords({ x: event.clientX, y: event.clientY });
      report(files, dropped ?? view.state.selection.main.from);
      return true;
    },
  });
}

export function MarkdownSourceInput({
  value,
  onChange,
  label,
  onSelectionChange,
  inputRef,
  readOnly = false,
  onFiles,
}: MarkdownSourceInputProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  // CodeMirror 확장은 한 번만 만든다. 콜백은 최신 것을 부르도록 ref로 넘긴다.
  const callbacks = useRef({ onChange, onSelectionChange, onFiles });
  const initial = useRef({ value, label, readOnly });
  // 읽기 전용 여부는 만든 뒤에도 바뀌므로 Compartment로 갈아 끼운다.
  const lockCompartment = useRef(new Compartment());
  // 입력으로 바깥에 알린 마지막 문서. 그 값이 다시 value로 돌아온 것은 이미 반영된 것이라 다시 넣지 않는다
  // (빠르게 입력할 때 한 박자 늦은 value로 문서를 덮어 글자를 잃지 않게).
  const lastEmitted = useRef(value);

  useEffect(() => {
    callbacks.current = { onChange, onSelectionChange, onFiles };
  });

  useEffect(() => {
    const reportChanges = EditorView.updateListener.of((update) => {
      const synced = update.transactions.some((tr) => tr.annotation(externalSync));
      if (update.docChanged && !synced) {
        lastEmitted.current = update.state.doc.toString();
        callbacks.current.onChange(lastEmitted.current);
      }
      if (update.selectionSet) {
        const { from, to } = update.state.selection.main;
        callbacks.current.onSelectionChange?.(from, to);
      }
    });
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: initial.current.value,
        extensions: [
          history(),
          shortcutKeymap,
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
          markdown(),
          EditorView.lineWrapping,
          lockCompartment.current.of(editLock(initial.current.readOnly)),
          EditorView.contentAttributes.of({ 'aria-label': initial.current.label }),
          tokenTheme,
          fileHandlers((files, at) => callbacks.current.onFiles?.(files, at)),
          reportChanges,
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: lockCompartment.current.reconfigure(editLock(readOnly)),
    });
  }, [readOnly]);

  // 바깥에서 값이 바뀌었으면(불러오기·백업 복원·작업본 폐기) 문서를 맞춘다. 입력으로 생긴 변경은 이미 같다.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value || value === lastEmitted.current) return;
    lastEmitted.current = value;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value]);

  useImperativeHandle(
    inputRef,
    () => ({
      getSelection() {
        const selection = viewRef.current?.state.selection.main;
        return { from: selection?.from ?? 0, to: selection?.to ?? 0 };
      },
      replace(text, from, to) {
        if (viewRef.current && !viewRef.current.state.readOnly)
          replaceDocument(viewRef.current, { text, from, to });
      },
      focus(range) {
        const view = viewRef.current;
        if (!view) return;
        if (range) {
          const docLength = view.state.doc.length;
          view.dispatch({
            selection: {
              anchor: Math.min(range.from, docLength),
              head: Math.min(range.to, docLength),
            },
          });
        }
        view.focus();
      },
    }),
    [],
  );

  return <div ref={hostRef} className="text-body text-b4 h-full rounded-b-lg font-mono" />;
}
