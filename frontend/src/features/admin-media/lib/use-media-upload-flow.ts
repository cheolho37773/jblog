'use client';

import type { MediaQuery } from './media-query';
import { useFileDrop } from './use-file-drop';
import { useMediaUploads } from './use-media-uploads';

type UseMediaUploadFlowOptions = {
  /** 가장 나중에 보낸 화면 조건을 읽는다(끝난 시점의 최신 조건을 쓰려고 값이 아니라 함수다). */
  current: () => MediaQuery;
  /** 조건을 바꿔 주소를 옮긴다(다른 조건은 그대로, 쪽은 기본 1쪽). */
  moveTo: (next: Partial<MediaQuery>) => void;
  /** 큰 창·확인창이 열려 있으면 끌어 놓은 파일을 받지 않는다. */
  blocked: boolean;
};

/**
 * 올리기(버튼·끌어 놓기)를 한 길로 묶는다. 올릴 종류는 파일을 받는 순간 보고 있는 탭이 정한다.
 * 끝났을 때는 그 시점의 최신 화면 조건으로 판단한다: 같은 탭이고 1쪽이 아니거나 검색 중이면
 * 검색어를 지우고 1쪽으로 옮겨 올린 파일을 보인다("미사용만"은 그대로).
 */
export function useMediaUploadFlow({ current, moveTo, blocked }: UseMediaUploadFlowOptions) {
  const uploads = useMediaUploads({
    onUploaded: (uploadedKind) => {
      const now = current();
      if (now.kind !== uploadedKind) return;
      if (now.page !== 1 || now.q !== '') moveTo({ q: '', page: 1 });
    },
  });
  const uploadHere = (files: File[]) => uploads.start(files, current().kind);
  const drop = useFileDrop({ blocked, onFiles: uploadHere });
  return { uploads, uploadHere, drop };
}
