'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useImageUploader } from '@/lib/media/use-image-uploader';
import { checkImageFile } from '@/lib/media/media-api';
import { MEDIA_MESSAGES, precheckMessage, uploadErrorMessage } from '@/lib/media/media-messages';
import type { PickedImage } from '@/components/admin/ImagePickerDialog';
import { imageMarkdown, shiftRange, uploadPlaceholder } from '../lib/markdown-commands';
import type { MarkdownSourceHandle } from '../components/MarkdownSourceInput';

// 에디터의 이미지 넣기 (지시서 M3-12a 규약 7·8·10): 선택 창의 고른 이미지를 커버·본문에 넣고,
// 붙여넣기·끌어 놓기로 들어온 파일은 자리 표시 글자를 넣은 뒤 업로드가 끝나면 이미지 글자로 바꾼다.

type PickerTarget = { kind: 'cover' } | { kind: 'body'; from: number; to: number };

const PLACEHOLDER_SEPARATOR = '\n';
const IMAGE_MIME_PREFIX = 'image/';

interface Options {
  sourceRef: RefObject<MarkdownSourceHandle | null>;
  /** 지금 본문 글자. 이 훅은 읽기만 한다. */
  contentMd: string;
  /** 발행·폐기 요청 중이면 true. 이미지를 넣지 않는다. */
  locked: boolean;
  onPickCover: (url: string) => void;
}

interface UploadOutcome {
  replacement: string;
  message: string | null;
}

const PLACEHOLDER_NUMBER = /\]\(uploading-(\d+)\)/g;

/** 본문에 남아 있는 업로드 자리 표시의 가장 큰 번호(없으면 0). */
function highestPlaceholderNumber(text: string): number {
  const numbers = [...text.matchAll(PLACEHOLDER_NUMBER)].map((match) => Number(match[1]));
  return Math.max(0, ...numbers);
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

export function useImageInsertion({ sourceRef, contentMd, locked, onPickCover }: Options) {
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const upload = useImageUploader();
  // 비동기 업로드가 끝났을 때 "그때의" 본문을 읽어야 하므로 렌더 값을 ref로도 둔다.
  const textRef = useRef(contentMd);
  const placeholderCount = useRef(0);
  // 마지막으로 열린 선택 창의 대상. 본문 선택 창이 닫히면 본문으로 포커스를 돌려준다.
  const lastPicker = useRef<PickerTarget | null>(null);
  // 고르지 않고 닫았을 때 되돌릴 본문 선택 범위(고르면 삽입 결과의 끝에 커서를 둔다).
  // 본문 선택 창이 열려 있는 동안의 대상 범위. 열린 사이 끝난 업로드가 본문을 바꾸므로 치환마다 보정한다(ref라 비동기 치환과 경합하지 않는다).
  const bodyRange = useRef<{ from: number; to: number } | null>(null);
  const selectionOnCancel = useRef<{ from: number; to: number } | null>(null);

  useEffect(() => {
    textRef.current = contentMd;
  });

  // 본문 선택 창이 닫힌 뒤(고르기·닫기·Esc 모두) 본문으로 포커스를 옮긴다. 창 안(inert)에서는 옮길 수 없다.
  // 입력 요소에 직접 focus()하면 캐럿이 처음으로 가므로 CodeMirror의 focus()로 선택을 되살린다.
  useEffect(() => {
    if (picker !== null) {
      lastPicker.current = picker;
      return;
    }
    const closed = lastPicker.current;
    lastPicker.current = null;
    const restore = selectionOnCancel.current ?? undefined;
    selectionOnCancel.current = null;
    if (closed?.kind === 'body') sourceRef.current?.focus(restore);
  }, [picker, sourceRef]);

  /** 입력으로 바뀐 본문을 렌더보다 먼저 알린다(같은 순간에 끝난 업로드가 낡은 글을 읽지 않게). */
  const noteText = useCallback((text: string) => {
    textRef.current = text;
  }, []);

  const openBodyPicker = () => {
    const input = sourceRef.current;
    if (locked || !input) return;
    const range = input.getSelection();
    bodyRange.current = range;
    setPicker({ kind: 'body', ...range });
  };

  const openCoverPicker = () => {
    if (!locked) setPicker({ kind: 'cover' });
  };

  function closePicker() {
    if (picker?.kind === 'body') selectionOnCancel.current = bodyRange.current;
    bodyRange.current = null;
    setPicker(null);
  }

  function insertIntoBody(target: { from: number; to: number }, media: PickedImage) {
    const input = sourceRef.current;
    if (!input) return;
    const text = textRef.current;
    const from = clamp(target.from, text.length);
    const to = clamp(target.to, text.length);
    const markdown = imageMarkdown(media.originalName, media.url);
    const end = from + markdown.length;
    input.replace(text.slice(0, from) + markdown + text.slice(to), end, end);
  }

  function selectImage(media: PickedImage) {
    const target = picker;
    const range = bodyRange.current;
    bodyRange.current = null;
    setPicker(null);
    if (!target || locked) return;
    if (target.kind === 'cover') onPickCover(media.url);
    else insertIntoBody(range ?? target, media);
  }

  /** text 안의 placeholder를 replacement로 바꾼다. 사용자가 이미 지웠으면 아무것도 하지 않는다. */
  function swapPlaceholder(placeholder: string, replacement: string) {
    const input = sourceRef.current;
    if (!input) return;
    const text = textRef.current;
    const start = text.indexOf(placeholder);
    if (start < 0) return;
    const end = start + placeholder.length;
    const shift = replacement.length - placeholder.length;
    // 커서·선택은 바뀐 글자 뒤라면 같이 밀고, 바뀐 글자 안이라면 그 뒤로 둔다.
    const follow = (pos: number) =>
      pos <= start ? pos : pos >= end ? pos + shift : start + replacement.length;
    const { from, to } = input.getSelection();
    input.replace(text.slice(0, start) + replacement + text.slice(end), follow(from), follow(to));
    if (bodyRange.current) {
      const change = { from: start, to: end, insertLength: replacement.length };
      bodyRange.current = shiftRange(bodyRange.current, change);
    }
  }

  /** 올린 결과: placeholder를 바꿀 글자(실패면 빈 글자)와 알릴 안내. 던지지 않는다. */
  async function uploadOutcome(file: File): Promise<UploadOutcome> {
    const check = checkImageFile(file);
    if (check !== 'ok') return { replacement: '', message: precheckMessage(check) };
    try {
      const media = await upload(file);
      return { replacement: imageMarkdown(media.originalName, media.url), message: null };
    } catch (error) {
      return { replacement: '', message: uploadErrorMessage(error) };
    }
  }

  /**
   * 파일은 한꺼번에 올리되, 결과는 붙여넣은 순서대로 본문에 반영한다.
   * 먼저 끝난 뒤쪽 이미지가 앞쪽 자리 표시보다 먼저 바뀌어 순서가 흔들리는 일이 없게 한다.
   */
  async function settleInOrder(files: File[], placeholders: string[]) {
    const outcomes = files.map(uploadOutcome);
    for (const [index, outcome] of outcomes.entries()) {
      const { replacement, message } = await outcome;
      swapPlaceholder(placeholders[index]!, replacement);
      if (message) setUploadMessage(message);
    }
  }

  function insertFiles(files: File[], at: number) {
    const input = sourceRef.current;
    if (locked || !input) return;
    setUploadMessage(null);
    const images = files.filter((file) => file.type.startsWith(IMAGE_MIME_PREFIX));
    if (images.length === 0) {
      setUploadMessage(MEDIA_MESSAGES.invalidType);
      return;
    }
    const text = textRef.current;
    // 저장본·백업에서 돌아온 옛 표시와 번호가 겹치면 치환이 엉뚱한 자리를 고르므로, 본문의 최대 번호 뒤에서 이어 센다.
    placeholderCount.current = Math.max(placeholderCount.current, highestPlaceholderNumber(text));
    const placeholders = images.map(() => uploadPlaceholder(++placeholderCount.current));
    const inserted = placeholders.join(PLACEHOLDER_SEPARATOR);
    const position = clamp(at, text.length);
    const end = position + inserted.length;
    input.replace(text.slice(0, position) + inserted + text.slice(position), end, end);
    void settleInOrder(images, placeholders);
  }

  return {
    picker,
    uploadMessage,
    noteText,
    openBodyPicker,
    openCoverPicker,
    closePicker,
    selectImage,
    insertFiles,
  };
}

export type ImageInsertion = ReturnType<typeof useImageInsertion>;
