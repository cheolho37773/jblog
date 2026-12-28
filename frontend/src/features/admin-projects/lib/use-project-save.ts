'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { NoticeControls } from '@/components/admin/use-notice';
import {
  PROJECT_TECH_QUERY_KEY,
  ProjectApiError,
  createProject,
  updateProject,
  type AdminProject,
  type ProjectCreateInput,
  type ProjectPatch,
} from './project-api';
import { addToProjectList, refreshProjectList, replaceInProjectList } from './project-list-cache';
import { EDITOR_MESSAGES, FORM_ERRORS } from './project-messages';
import type { ProjectForm } from './use-project-form';

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const SLUG_TAKEN_CODE = 'PROJECT_SLUG_TAKEN';
const THUMBNAIL_REQUIRED_CODE = 'THUMBNAIL_REQUIRED';

/** 화면을 떠난 뒤 늦게 끝난 저장이 다른 화면의 주소·안내를 바꾸지 않게 한다. */
function useMountedRef() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/**
 * 화면은 그대로 두고 주소만 편집 주소로 바꾼다. router.replace는 라우트가 달라 편집기를 새로 마운트해 요청 중 고친 입력을 잃는다.
 * 첫 인자를 null로 둔다: Next의 내부 표식(__NA)이 든 state를 넘기면 Next가 경로 동기화를 건너뛴다(글 에디터와 같다).
 */
function replaceAddressOnly(projectId: number) {
  window.history.replaceState(null, '', `/admin/projects/${projectId}`);
}

type ProjectSaveOptions = {
  form: ProjectForm;
  notify: NoticeControls;
  /** 본문 이미지가 올라가는 중이면 true. 자리 표시가 든 본문을 저장하지 않게 막는다(규약 24). */
  uploading: boolean;
};

/**
 * 프로젝트 저장 흐름 (지시서 M4-10b 규약 18~22). 첫 저장은 POST, 그 뒤는 바뀐 필드만 PATCH다.
 * 요청은 항상 1개이고, 실패해도 입력은 건드리지 않는다. 목록 캐시는 화면을 떠난 뒤에 온 응답도 반영한다.
 */
export function useProjectSave({ form, notify, uploading }: ProjectSaveOptions) {
  const queryClient = useQueryClient();
  const mounted = useMountedRef();
  const [saving, setSaving] = useState(false);
  // state는 잠금 표시를 그리고, ref는 같은 틱의 중복 누름을 막는다.
  const inFlight = useRef(false);
  /** 주소 변경 확인을 기다리는 변경. 있으면 확인창이 열려 있다. */
  const [unconfirmedChange, setUnconfirmedChange] = useState<ProjectPatch | null>(null);

  function showFailure(error: unknown) {
    if (!(error instanceof ProjectApiError)) {
      notify.alert(EDITOR_MESSAGES.saveFailed);
      return;
    }
    if (error.isSignedOut) return;
    if (error.code === SLUG_TAKEN_CODE) {
      form.showErrors({ slug: FORM_ERRORS.slugTaken });
    } else if (error.code === THUMBNAIL_REQUIRED_CODE) {
      form.showErrors({ thumbnailUrl: FORM_ERRORS.thumbnailRequired });
    } else if (error.status === HTTP_NOT_FOUND) {
      notify.alert(EDITOR_MESSAGES.goneOnSave);
    } else if (error.status === HTTP_BAD_REQUEST) {
      notify.alert(EDITOR_MESSAGES.badRequest);
      // 고른 기술이 그사이 삭제됐을 수 있다. 목록을 새로 받아 "삭제된 기술"을 보인다.
      void queryClient.invalidateQueries({ queryKey: PROJECT_TECH_QUERY_KEY });
    } else {
      notify.alert(EDITOR_MESSAGES.saveFailed);
    }
  }

  async function send(request: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await request();
    } catch (error) {
      if (mounted.current) showFailure(error);
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  async function create(input: ProjectCreateInput) {
    const fillBlankSlug = form.trackBlankSlug();
    const created = await createProject(input);
    addToProjectList(queryClient, created);
    void refreshProjectList(queryClient);
    if (!mounted.current) return;
    form.acceptSaved(created);
    if (input.slug === undefined) fillBlankSlug(created.slug);
    replaceAddressOnly(created.id);
    notify.status(EDITOR_MESSAGES.created);
  }

  async function update({ id }: AdminProject, change: ProjectPatch) {
    const updated = await updateProject(id, change);
    replaceInProjectList(queryClient, updated);
    void refreshProjectList(queryClient);
    if (!mounted.current) return;
    form.acceptSaved(updated);
    notify.status(EDITOR_MESSAGES.saved);
  }

  function sendChange(change: ProjectPatch) {
    const saved = form.currentSaved();
    if (!saved) throw new Error('편집 중인 프로젝트가 없습니다');
    void send(() => update(saved, change));
  }

  function save() {
    if (inFlight.current || uploading) return;
    notify.clear();
    const plan = form.submit();
    if (plan.type === 'create') void send(() => create(plan.input));
    else if (plan.type === 'unchanged') notify.status(EDITOR_MESSAGES.unchanged);
    else if (plan.type === 'update' && plan.slugChanged) setUnconfirmedChange(plan.change);
    else if (plan.type === 'update') sendChange(plan.change);
  }

  function confirmSlugChange() {
    if (!unconfirmedChange) return;
    setUnconfirmedChange(null);
    sendChange(unconfirmedChange);
  }

  return {
    saving,
    save,
    confirmingSlug: unconfirmedChange !== null,
    confirmSlugChange,
    cancelSlugChange: () => setUnconfirmedChange(null),
  };
}
