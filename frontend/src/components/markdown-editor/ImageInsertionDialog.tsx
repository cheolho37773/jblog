'use client';

import { ImagePickerDialog } from '@/components/admin/ImagePickerDialog';
import type { ImageInsertion } from './use-image-insertion';

/** 커버·본문 이미지 버튼이 함께 쓰는 이미지 선택 창. 열려 있을 때만 그린다. */
export function ImageInsertionDialog({ images }: { images: ImageInsertion }) {
  if (!images.picker) return null;
  return (
    <ImagePickerDialog
      onSelect={images.selectImage}
      onClose={images.closePicker}
      // 본문 이미지는 창이 닫힌 뒤 에디터가 본문 포커스를 정한다(선택 범위를 지키려고).
      returnFocus={images.picker.kind !== 'body'}
    />
  );
}
