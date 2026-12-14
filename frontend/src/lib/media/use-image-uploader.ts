import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { IMAGE_LIST_QUERY_KEY, uploadImage, type MediaDto } from './media-api';

/** 이미지를 올리고, 성공하면 [업로드한 이미지] 목록 캐시를 낡은 것으로 표시한다(다음에 열 때 새로 불러온다). */
export function useImageUploader(): (file: File) => Promise<MediaDto> {
  const queryClient = useQueryClient();
  return useCallback(
    async (file) => {
      const media = await uploadImage(file);
      void queryClient.invalidateQueries({ queryKey: IMAGE_LIST_QUERY_KEY });
      return media;
    },
    [queryClient],
  );
}
