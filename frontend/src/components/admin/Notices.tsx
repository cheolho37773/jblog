export type Notice = { kind: 'status' | 'alert'; text: string };

export function Notices({ notice }: { notice: Notice | null }) {
  return (
    <>
      {/* 안내 영역은 내용이 생기기 전에도 있어야 보조기기가 변화를 알린다. */}
      <p aria-live="polite" className="text-b5 text-muted empty:hidden">
        {notice?.kind === 'status' ? notice.text : ''}
      </p>
      {notice?.kind === 'alert' && (
        <p role="alert" className="text-b5 text-danger">
          {notice.text}
        </p>
      )}
    </>
  );
}
