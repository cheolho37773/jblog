import { useMemo, useState } from 'react';
import type { Notice } from '@/components/admin/Notices';

export interface NoticeControls {
  status(text: string): void;
  alert(text: string): void;
  clear(): void;
}

/** 요청 결과를 한 곳에 알린다. 다음 동작을 시작할 때 clear로 이전 안내를 지운다(규약 18). */
export function useNotice(): { notice: Notice | null; notify: NoticeControls } {
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useMemo<NoticeControls>(
    () => ({
      status: (text) => setNotice({ kind: 'status', text }),
      alert: (text) => setNotice({ kind: 'alert', text }),
      clear: () => setNotice(null),
    }),
    [],
  );
  return { notice, notify };
}
