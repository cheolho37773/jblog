// 새 글 발행 실패 안내를 편집 화면으로 넘기는 같은 탭 메모리 (지시서 M3-11 판정 15).
// /admin/posts/new에서 글을 만든 뒤 발행이 실패해도 편집 주소로 옮겨 간다(글은 이미 생겼다).
// 새 화면은 따로 마운트되므로, 실패 안내와 409 자동저장 중단 상태를 글 id 키로 여기에 한 번만 맡긴다.
// URL·브라우저 저장소에는 넣지 않는다. 새로고침하면 사라져도 된다.

export interface PublishFailureNotice {
  message: string;
  /** 409였다: 편집 화면에서도 자동저장을 멈춘다. */
  stopped: boolean;
}

const pendingNotices = new Map<number, PublishFailureNotice>();

export function leavePublishFailure(postId: number, notice: PublishFailureNotice): void {
  pendingNotices.set(postId, notice);
}

/** 맡긴 안내를 꺼내고 바로 지운다. 같은 글을 다시 열면 남아 있지 않다. */
export function takePublishFailure(postId: number): PublishFailureNotice | undefined {
  const notice = pendingNotices.get(postId);
  pendingNotices.delete(postId);
  return notice;
}
