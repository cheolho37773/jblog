'use client';

import type { AdminCategory, AdminPost, EditorFields, EditorMode } from '../lib/editor-fields';
import { AddressSeoCard } from './AddressSeoCard';
import { ClassificationCard } from './ClassificationCard';
import { CoverSummaryCard } from './CoverSummaryCard';
import { LockedContext, type InstantControls } from './panel-fields';

// 발행 설정 (지시서 M3-11 규약 10·M4-U6 규약 12~15, 프론트 §7.3 PublishPanel). 글의 부가 필드를 카드 3개로 모은다.
// 발행 글(revision)의 내용 필드는 "수정사항 발행 시 반영"이고, Featured·주소·예약 시각은 작업본을 거치지 않고 공개본에 바로
// 반영되는 "즉시 반영" 필드다(M3-12b2 규약 2·4~6): Featured는 스위치, 주소·예약 시각은 버튼으로 확인창을 연다.

export interface PublishPanelProps {
  mode: EditorMode;
  post: AdminPost | null;
  fields: EditorFields;
  categories: AdminCategory[];
  onEdit: (patch: Partial<EditorFields>) => void;
  /** 발행·폐기 요청 중이면 true. 모든 입력을 잠근다. */
  locked: boolean;
  /** 커버의 [이미지 선택]을 눌렀을 때. 창은 에디터가 하나만 둔다. */
  onPickCover: () => void;
  /** 발행 글(revision)의 즉시 반영 필드 조작. 초안·새 글이면 넘기지 않는다. */
  instant?: InstantControls;
}

export function PublishPanel({
  mode,
  post,
  fields,
  categories,
  onEdit,
  locked,
  onPickCover,
  instant,
}: PublishPanelProps) {
  const reflectsOnPublish = mode === 'revision';
  return (
    <LockedContext.Provider value={locked}>
      <aside aria-label="발행 설정" className="flex min-w-0 flex-col gap-4">
        <ClassificationCard
          post={post}
          fields={fields}
          categories={categories}
          onEdit={onEdit}
          instant={instant}
        />
        <CoverSummaryCard
          fields={fields}
          onEdit={onEdit}
          onPickCover={onPickCover}
          reflectsOnPublish={reflectsOnPublish}
        />
        <AddressSeoCard
          fields={fields}
          onEdit={onEdit}
          reflectsOnPublish={reflectsOnPublish}
          instant={instant}
        />
      </aside>
    </LockedContext.Provider>
  );
}
