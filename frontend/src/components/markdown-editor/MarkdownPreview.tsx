'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Prose } from '@/lib/markdown/Prose';
import {
  MAX_PREVIEW_CHARS,
  renderPreview,
  type PreviewFailure,
} from '@/lib/markdown-preview/render-preview';

// 에디터 미리보기 (지시서 M3-11 규약 12, M3 결정 2). 렌더는 서버 액션(공개 상세와 같은 renderMarkdown)이 하고,
// 여기서는 입력이 멈춘 뒤 500ms에 요청해 마지막 요청의 결과만 보인다(늦게 온 이전 응답은 버린다).
// Prose는 lib/markdown/Prose에서 직접 가져온다: lib/markdown 진입점은 shiki·unified를 함께 끌고 온다.

export const PREVIEW_DEBOUNCE_MS = 500;

type FailureKind = PreviewFailure | 'error';

const FAILURE_MESSAGES: Record<FailureKind, string> = {
  unauthorized: '로그인이 만료되어 미리보기를 만들지 못했습니다. 새로고침해 다시 로그인해 주세요.',
  too_large: `글이 너무 길어 미리보기를 만들 수 없습니다(최대 ${MAX_PREVIEW_CHARS.toLocaleString('ko-KR')}자).`,
  error: '미리보기를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.',
};

type PreviewState =
  | { kind: 'idle' }
  | { kind: 'rendered'; node: ReactNode }
  | { kind: 'failed'; reason: FailureKind };

export function MarkdownPreview({ markdown }: { markdown: string }) {
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  // 요청마다 번호를 매겨, 응답이 왔을 때 마지막 요청이 아니면 버린다.
  const latestRequest = useRef(0);

  useEffect(() => {
    const requestId = latestRequest.current + 1;
    latestRequest.current = requestId;
    const timer = setTimeout(async () => {
      let next: PreviewState;
      if (markdown.length > MAX_PREVIEW_CHARS) {
        next = { kind: 'failed', reason: 'too_large' };
      } else {
        try {
          const result = await renderPreview(markdown);
          next = result.ok
            ? { kind: 'rendered', node: result.node }
            : { kind: 'failed', reason: result.reason };
        } catch {
          next = { kind: 'failed', reason: 'error' };
        }
      }
      if (latestRequest.current === requestId) setPreview(next);
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [markdown]);

  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-b5 text-muted empty:hidden">
        {preview.kind === 'failed' ? FAILURE_MESSAGES[preview.reason] : ''}
      </p>
      {preview.kind === 'rendered' && <Prose>{preview.node}</Prose>}
    </div>
  );
}
