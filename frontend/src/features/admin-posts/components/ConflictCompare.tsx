'use client';

import { useId, useMemo } from 'react';
import { cn } from '@/lib/cn';
import type { EditorFields } from '../lib/editor-fields';
import { diffBody, diffFields, type DiffLine } from '../lib/conflict-diff';

// 충돌 확인창·강제 발행 확인창의 "변경 비교" 영역 (지시서 M3-12b1 규약 4·10).
// 색만으로 구분하지 않도록 줄마다 표시 글자(`+ ` 내 버전에만 · `- ` 서버 버전에만 · `  ` 같음)를 붙인다.
// 내용이 길면 영역(region "변경 비교") 안에서 세로로 스크롤한다. 키보드로도 스크롤할 수 있게 영역이 포커스를 받는다.

type ShownKind = Exclude<DiffLine['kind'], 'folded'>;

const LINE_MARKERS: Record<ShownKind, string> = { added: '+ ', removed: '- ', same: '  ' };

const LINE_STYLES: Record<DiffLine['kind'], string> = {
  added: 'bg-primary-soft text-strong',
  removed: 'text-danger',
  same: 'text-body',
  folded: 'text-muted',
};

const SAME_FIELDS_TEXT = '내용이 같습니다.';
const foldedText = (count: number) => `… 같은 줄 ${count}개`;

function lineText(line: DiffLine): string {
  if (line.kind === 'folded') return foldedText(line.count ?? 0);
  return `${LINE_MARKERS[line.kind]}${line.text}`;
}

type CompareLabels = {
  /** 비교의 기준(왼쪽): 서버 버전 또는 최신 공개본. */
  server: string;
  /** 내 쪽: 내 버전 또는 내 작업본. */
  mine: string;
};

function BodyDiff({ lines }: { lines: DiffLine[] }) {
  return (
    <pre className="bg-code-bg text-b5 mt-2 rounded-md p-3 font-mono break-words whitespace-pre-wrap">
      {lines.map((line, index) => (
        // 줄은 다시 그릴 때 순서가 바뀌지 않는 표시 전용 목록이라 위치를 키로 쓴다.
        <span key={index} className={cn('block', LINE_STYLES[line.kind])}>
          {lineText(line)}
          {'\n'}
        </span>
      ))}
    </pre>
  );
}

function FieldsDiff({ server, mine }: { server: EditorFields; mine: EditorFields }) {
  const changes = useMemo(() => diffFields(server, mine), [server, mine]);
  if (changes.length === 0) return <p className="text-b5 text-body mt-2">{SAME_FIELDS_TEXT}</p>;
  return (
    <ul className="mt-2 flex flex-col gap-1">
      {changes.map((change) => (
        <li key={change.name} className="text-b5 text-body break-words">
          <span className="text-b5-medium text-strong">{change.label}:</span> {change.server} →{' '}
          {change.mine}
        </li>
      ))}
    </ul>
  );
}

export function ConflictCompare({
  server,
  mine,
  labels,
}: {
  server: EditorFields;
  mine: EditorFields;
  labels: CompareLabels;
}) {
  const headingId = useId();
  const legendId = useId();
  const lines = useMemo(
    () => diffBody(server.contentMd, mine.contentMd),
    [server.contentMd, mine.contentMd],
  );
  const direction = `${labels.server} → ${labels.mine}`;

  return (
    <div className="mt-4">
      <h3 id={headingId} className="text-b4-medium text-strong">
        변경 비교
      </h3>
      <p id={legendId} className="text-b5 text-muted mt-1">
        {`- ${labels.server}에만 있는 줄 · + ${labels.mine}에만 있는 줄`}
      </p>
      <section
        aria-labelledby={headingId}
        aria-describedby={legendId}
        tabIndex={0}
        className="border-border mt-2 max-h-72 overflow-y-auto rounded-md border p-3"
      >
        <h4 className="text-b5-medium text-strong">본문</h4>
        <BodyDiff lines={lines} />
        <h4 className="text-b5-medium text-strong mt-4">{`본문 밖 필드 (${direction})`}</h4>
        <FieldsDiff server={server} mine={mine} />
      </section>
    </div>
  );
}
