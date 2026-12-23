import { useTimedMessage } from './use-timed-message';
import type { PostEditorState } from './use-post-editor';

const SAVED_MESSAGE = '임시저장되었습니다';
const ALREADY_SAVED_MESSAGE = '이미 저장된 상태입니다';

/**
 * 제목 없는 새 글은 서버에 만들어지지 않는다. save()는 변경이 없으면 제목 검사 전에 true를 돌려주므로
 * 빈 새 글에서 "이미 저장된 상태"라는 잘못된 안내가 나오지 않게 토스트 경로에서 따로 가른다.
 */
function isUntitledNewPost(editor: PostEditorState) {
  return editor.snapshot.mode === 'new' && editor.fields.title.trim() === '';
}

/**
 * 수동 임시저장([임시저장] 버튼·Ctrl/Cmd+S)을 실행하고 결과를 토스트 글자로 알린다(FIX-222).
 * 실패·제목 없는 새 글·잠금 중처럼 저장하지 못한 경우는 기존 상태 글씨·오류 안내에 맡기고 토스트를 띄우지 않는다.
 */
export function useManualSaveToast(editor: PostEditorState) {
  const { message, show } = useTimedMessage();

  async function saveManually() {
    // 저장 요청 전의 변경 여부로 "저장함"과 "저장할 것이 없음"을 가른다(save는 둘 다 true).
    const hadChanges = editor.dirty;
    const untitledNew = isUntitledNewPost(editor);
    const saved = await editor.save('manual');
    if (!saved || untitledNew) return;
    show(hadChanges ? SAVED_MESSAGE : ALREADY_SAVED_MESSAGE);
  }

  return { toastMessage: message, saveManually };
}
