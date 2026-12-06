'use client';

import { useState } from 'react';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import type { PostEditorState } from '../hooks/use-post-editor';
import type { ScheduleChangeResult, SlugChangeResult } from '../hooks/use-instant-fields';
import { ScheduleChangeDialog } from './ScheduleChangeDialog';
import { SlugChangeDialog, type SlugChangeError } from './SlugChangeDialog';
import { UnpublishDialog } from './UnpublishDialog';

// 발행 글(revision) 편집 화면의 즉시 반영·비공개 확인창 (지시서 M3-12b2 규약 5~7). 요청과 결과 반영은 usePostEditor가 하고,
// 여기서는 결과에 따라 확인창을 닫거나(성공·편집 화면에 알린 실패) 확인창 안에 거부 이유를 보인다.

export type RevisionDialog = 'slug' | 'schedule' | 'unpublish';

type DialogHostProps = { editor: PostEditorState; onClose: () => void };

/** 확인창 안에서 알릴 결과인가. 그 밖(성공·편집 화면에 알린 실패)이면 확인창을 닫는다. */
const keepsDialogOpen = (result: SlugChangeResult | ScheduleChangeResult) =>
  result === 'reserved' || result === 'invalid';

function slugErrorOf(result: SlugChangeResult | null, suggestions: string[]): SlugChangeError {
  if (result === 'reserved') return { kind: 'reserved', suggestions };
  if (result === 'invalid') return { kind: 'invalid' };
  return null;
}

function SlugDialog({ editor, onClose }: DialogHostProps) {
  const [result, setResult] = useState<SlugChangeResult | null>(null);
  const error = slugErrorOf(result, editor.slugSuggestions);

  async function submit(slug: string) {
    setResult(null);
    const outcome = await editor.changeSlug(slug);
    if (keepsDialogOpen(outcome)) setResult(outcome);
    else onClose();
  }

  return (
    <SlugChangeDialog
      currentSlug={editor.snapshot.post?.slug ?? editor.fields.slug}
      pending={editor.busy}
      error={error}
      onSubmit={(slug) => void submit(slug)}
      onCancel={onClose}
    />
  );
}

function ScheduleDialog({ editor, onClose }: DialogHostProps) {
  const [invalid, setInvalid] = useState(false);

  async function submit(publishedAt: string) {
    setInvalid(false);
    const outcome = await editor.changeSchedule(publishedAt);
    if (keepsDialogOpen(outcome)) setInvalid(true);
    else onClose();
  }

  return (
    <ScheduleChangeDialog
      currentPublishedAt={editor.snapshot.post?.publishedAt ?? ''}
      pending={editor.busy}
      invalid={invalid}
      onSubmit={(publishedAt) => void submit(publishedAt)}
      onCancel={onClose}
    />
  );
}

/**
 * 비공개 확인창(규약 7). 작업본이 있으면 합침·버림을 고르게 하고, 없으면 확인만 받는다. 고르는 동안 자동저장이 작업본을 만들면
 * 선택 확인창으로 바뀐다(지금 서버 상태에 맞는 요청을 보내기 위해). 확정하면 닫고 요청은 에디터가 잠근 채 진행한다.
 */
function UnpublishDialogs({ editor, onClose }: DialogHostProps) {
  if (editor.snapshot.draft) {
    return (
      <UnpublishDialog
        onCancel={onClose}
        onConfirm={(choice) => {
          onClose();
          void editor.unpublish(choice);
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      title="글을 비공개로 바꿀까요?"
      description="공개 사이트에서 내려가고 초안이 됩니다."
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        void editor.unpublish();
      }}
    />
  );
}

export function RevisionDialogs({
  open,
  editor,
  onClose,
}: DialogHostProps & { open: RevisionDialog }) {
  if (open === 'slug') return <SlugDialog editor={editor} onClose={onClose} />;
  if (open === 'schedule') return <ScheduleDialog editor={editor} onClose={onClose} />;
  return <UnpublishDialogs editor={editor} onClose={onClose} />;
}
