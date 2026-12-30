'use client';

import { useEffect, useState, type DragEvent } from 'react';

type DragLike = { dataTransfer: DataTransfer | null };

/**
 * 파일을 끌고 있는지. 끄는 동안(dragenter·dragover)은 files가 비어 있어 types로만 알 수 있다.
 * 글자·링크를 끌면 "Files"가 없으므로 반응하지 않는다.
 */
function isDraggingFiles({ dataTransfer }: DragLike): boolean {
  return Array.from(dataTransfer?.types ?? []).includes('Files');
}

type UseFileDropOptions = {
  /** 파일을 놓았을 때(받을 수 있는 상태일 때만). */
  onFiles: (files: File[]) => void;
  /** 큰 창·확인창이 열려 있으면 true: 놓은 파일을 받지 않는다. */
  blocked: boolean;
};

/**
 * 끌어 놓기 (지시서 M4-U8a 규약 12). 돌려주는 props를 놓을 자리 요소에 펼쳐 쓴다.
 * 화면 밖(사이드바 등)에 파일을 놓아도 브라우저가 그 파일을 현재 창에서 열지 않도록 window에서도 기본 동작을 막는다.
 */
export function useFileDrop({ onFiles, blocked }: UseFileDropOptions) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const preventFileOpen = (event: globalThis.DragEvent) => {
      if (isDraggingFiles(event)) event.preventDefault();
    };
    window.addEventListener('dragover', preventFileOpen);
    window.addEventListener('drop', preventFileOpen);
    return () => {
      window.removeEventListener('dragover', preventFileOpen);
      window.removeEventListener('drop', preventFileOpen);
    };
  }, []);

  function showDropTarget(event: DragEvent<HTMLElement>) {
    if (!isDraggingFiles(event)) return;
    event.preventDefault();
    if (!blocked) setDragging(true);
  }

  function leave(event: DragEvent<HTMLElement>) {
    // 안쪽 요소로 옮겨 가는 것은 벗어난 것이 아니다.
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setDragging(false);
  }

  function drop(event: DragEvent<HTMLElement>) {
    if (!isDraggingFiles(event)) return;
    // 막지 않으면 브라우저가 파일을 현재 창에서 열어 버린다.
    event.preventDefault();
    setDragging(false);
    if (blocked) return;
    onFiles(Array.from(event.dataTransfer.files));
  }

  return {
    dragging: dragging && !blocked,
    dropProps: {
      onDragEnter: showDropTarget,
      onDragOver: showDropTarget,
      onDragLeave: leave,
      onDrop: drop,
    },
  };
}
