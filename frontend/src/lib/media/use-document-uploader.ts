import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { MEDIA_QUERY_KEY, uploadDocument, type MediaDto } from './media-api';

/** PDF를 올리고, 성공하면 [admin, media] 아래 목록 캐시를 낡은 것으로 표시한다(미디어 화면이 다음에 새로 불러온다). */
export function useDocumentUploader(): (file: File) => Promise<MediaDto> {
  const queryClient = useQueryClient();
  return useCallback(
    async (file) => {
      const media = await uploadDocument(file);
      void queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY });
      return media;
    },
    [queryClient],
  );
}
