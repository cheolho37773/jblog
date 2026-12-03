// 미리보기 렌더의 진입점 (지시서 M3-11 테스트 대상 인터페이스). 에디터·미리보기 페이지는 이 모듈만 가져온다.
// 실제 서버 액션은 render-preview-action.ts('use server')에 있다. 서버 액션 파일은 async 함수만 내보낼 수 있어
// 한도 상수와 함께 여기서 다시 내보낸다. 클라이언트 번들에는 서버 액션 참조만 들어가고 렌더 코드는 들어가지 않는다.
export { MAX_PREVIEW_CHARS } from './preview-limits';
export type { PreviewFailure, PreviewResult } from './preview-result';
export { renderPreview } from './render-preview-action';
