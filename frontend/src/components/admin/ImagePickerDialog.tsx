'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Button } from '@/components/ui/Button';
import { trapTabFocus } from '@/components/layout/useModalDialog';
import { cn } from '@/lib/cn';
import { useImageUploader } from '@/lib/media/use-image-uploader';
import {
  checkImageFile,
  IMAGE_LIST_QUERY_KEY,
  IMAGE_UPLOAD_MIME_TYPES,
  listImages,
  MediaApiError,
  type MediaDto,
} from '@/lib/media/media-api';
import { MEDIA_MESSAGES, precheckMessage, uploadErrorMessage } from '@/lib/media/media-messages';

// 이미지 선택 창 (지시서 M3-12a 규약 4~6, 프론트 §7.3 "이미지 선택 창"). 커버와 본문 이미지 버튼이 함께 쓴다.
// 열려 있을 때만 그린다(ConfirmDialog와 같다). 네이티브 <dialog>.showModal이 바깥을 inert로 만들고 Esc로 닫는다.

export type PickedImage = Pick<MediaDto, 'url' | 'originalName'>;

type ImagePickerDialogProps = {
  onSelect: (media: PickedImage) => void;
  onClose: () => void;
  /**
   * 창이 닫힌 뒤 포커스를 열기 전 자리로 돌릴지(기본 true). 호출한 쪽이 직접 포커스를 정하면 false로 둔다
   * (본문 입력은 요소에 바로 focus()하면 선택이 사라져서 CodeMirror의 focus()를 써야 한다).
   */
  returnFocus?: boolean;
};

type TabId = 'local' | 'uploaded';

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'local', label: '내 컴퓨터에서' },
  { id: 'uploaded', label: '업로드한 이미지' },
];

const LIST_PAGE_SIZE = 24;
const FILE_ACCEPT = IMAGE_UPLOAD_MIME_TYPES.join(',');
const UPLOADING_TEXT = '업로드 중…';
const LOADING_LIST_TEXT = '이미지를 불러오는 중…';

/**
 * 창을 연 때 포커스가 있던 곳을 기억했다가, 창이 사라진 뒤 돌려 준다(Esc·[닫기]·고르기 모두).
 * 닫는 동안은 바깥이 inert라 포커스를 옮길 수 없으므로 창이 DOM에서 빠진 뒤에 한다.
 * 호출한 쪽이 다른 곳(예: 본문 입력)에 포커스를 두려면 창이 닫힌 뒤의 효과에서 하면 이 복귀를 덮어쓴다.
 */
function useFocusReturn(dialogRef: RefObject<HTMLDialogElement | null>, enabled: boolean) {
  const enabledRef = useRef(enabled);
  useEffect(() => {
    enabledRef.current = enabled;
  });
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // 개발 모드의 효과 재실행에서는 showModal이 옮긴 포커스를 다시 기억하지 않는다.
    if (opener.current === null && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement;
    }
    if (!dialog.open) dialog.showModal();
    return () => {
      if (enabledRef.current && !dialog.isConnected) opener.current?.focus();
    };
  }, [dialogRef]);
}

/** 선택 창이 닫힌 뒤 늦게 끝난 업로드가 호출한 쪽을 바꾸지 않게 한다. */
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

export function ImagePickerDialog({
  onSelect,
  onClose,
  returnFocus = true,
}: ImagePickerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tabsId = useId();
  const [tab, setTab] = useState<TabId>('local');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  useFocusReturn(dialogRef, returnFocus);
  const mounted = useMountedRef();
  const upload = useImageUploader();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.addEventListener('keydown', trapTabFocus);
    return () => dialog.removeEventListener('keydown', trapTabFocus);
  }, []);

  async function uploadFile(file: File) {
    const check = checkImageFile(file);
    if (check !== 'ok') {
      setUploadError(precheckMessage(check));
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const media = await upload(file);
      if (mounted.current) onSelect(media);
    } catch (error) {
      if (mounted.current) setUploadError(uploadErrorMessage(error));
    } finally {
      if (mounted.current) setUploading(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="bg-surface text-body border-border shadow-md backdrop:bg-overlay m-auto w-full max-w-2xl rounded-lg border p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-h4 text-strong">
          이미지 선택
        </h2>
        <Button variant="outline" className="px-4 py-2" onClick={onClose}>
          닫기
        </Button>
      </div>
      <PickerTabs idPrefix={tabsId} selected={tab} disabled={uploading} onSelect={setTab} />
      <div
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
        className="mt-4"
      >
        {tab === 'local' ? (
          <LocalUploadPanel uploading={uploading} error={uploadError} onFile={uploadFile} />
        ) : (
          <UploadedImagesPanel onSelect={onSelect} />
        )}
      </div>
    </dialog>
  );
}

function PickerTabs({
  idPrefix,
  selected,
  disabled,
  onSelect,
}: {
  idPrefix: string;
  selected: TabId;
  disabled: boolean;
  onSelect: (tab: TabId) => void;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // 방향키는 포커스만 옮기고, 탭 선택은 Enter·Space(클릭)로 한다(수동 활성화).
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = TABS.length - 1;
    const targets: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabRefs.current[next]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label="이미지 가져오는 방법"
      className="bg-bg-subtle mt-4 flex rounded-md p-1"
    >
      {TABS.map(({ id, label }, index) => (
        <button
          key={id}
          ref={(element) => {
            tabRefs.current[index] = element;
          }}
          id={`${idPrefix}-${id}`}
          type="button"
          role="tab"
          aria-selected={selected === id}
          aria-controls={`${idPrefix}-panel`}
          // 선택된 탭만 Tab 순서에 두고 나머지는 방향키로 간다.
          tabIndex={selected === id ? 0 : -1}
          disabled={disabled}
          onClick={() => onSelect(id)}
          onKeyDown={(event) => moveFocus(event, index)}
          className={cn(
            'text-b5-medium min-h-9 flex-1 rounded-sm px-3 disabled:cursor-not-allowed disabled:opacity-50',
            selected === id ? 'bg-surface text-strong' : 'text-muted hover:text-strong',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function LocalUploadPanel({
  uploading,
  error,
  onFile,
}: {
  uploading: boolean;
  error: string | null;
  onFile: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  // 한 번에 한 장: 여러 장이면 첫 장만 올린다.
  function pick(files: FileList | File[] | null | undefined) {
    const [first] = Array.from(files ?? []);
    if (first && !uploading) onFile(first);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    // 막지 않으면 브라우저가 파일을 현재 창에서 열어 버린다.
    event.preventDefault();
    setDragging(false);
    pick(event.dataTransfer.files);
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'border-border-strong flex flex-col items-center gap-3 rounded-md border-2 border-dashed px-6 py-10',
          dragging && 'border-primary bg-primary-soft',
        )}
      >
        <p className="text-b4 text-muted">여기에 이미지를 끌어 놓으세요</p>
        <Button
          variant="outline"
          className="px-4 py-2"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          파일 선택
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={FILE_ACCEPT}
          hidden
          tabIndex={-1}
          onChange={(event) => {
            pick(event.target.files);
            // 같은 파일을 다시 고를 수 있게 비운다(실패 뒤 재시도).
            event.target.value = '';
          }}
        />
      </div>
      <p aria-live="polite" className="text-b5 text-muted">
        {uploading ? UPLOADING_TEXT : ''}
      </p>
      {error && (
        <p role="alert" className="text-b5 text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** 목록 조회 실패 안내. 401이면 로그인 페이지로 이동하는 중이라 띄우지 않는다. */
function ListFailure({ error }: { error: unknown }) {
  if (error instanceof MediaApiError && error.isSignedOut) return null;
  return (
    <p role="alert" className="text-b5 text-danger">
      {MEDIA_MESSAGES.listFailed}
    </p>
  );
}

function PageControls({
  page,
  totalPages,
  busy,
  onPage,
}: {
  page: number;
  totalPages: number;
  /** 다른 쪽을 불러오는 중이면 쪽 이동을 막는다. */
  busy: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-center gap-3">
      <Button
        variant="outline"
        className="px-4 py-2"
        disabled={page <= 1 || busy}
        onClick={() => onPage(page - 1)}
      >
        이전
      </Button>
      <span className="text-b5 text-body">{`${page} / ${totalPages}`}</span>
      <Button
        variant="outline"
        className="px-4 py-2"
        disabled={page >= totalPages || busy}
        onClick={() => onPage(page + 1)}
      >
        다음
      </Button>
    </div>
  );
}

function UploadedImagesPanel({ onSelect }: { onSelect: (media: PickedImage) => void }) {
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: [...IMAGE_LIST_QUERY_KEY, page],
    queryFn: () => listImages(page, LIST_PAGE_SIZE),
    // 쪽을 넘기는 동안 이전 쪽을 보여 화면이 깜빡이지 않게 한다.
    placeholderData: keepPreviousData,
  });
  const listPage = list.data;
  // 첫 조회뿐 아니라 쪽을 넘기는 조회(이전 쪽을 보여 주는 중)도 불러오는 중이다.
  const loading = list.isPending || list.isPlaceholderData;

  return (
    <div className="flex flex-col gap-4">
      <p aria-live="polite" className="text-b5 text-muted">
        {loading ? LOADING_LIST_TEXT : ''}
      </p>
      {list.isError && <ListFailure error={list.error} />}
      {listPage && listPage.items.length === 0 && (
        <p className="text-b4 text-muted">{MEDIA_MESSAGES.listEmpty}</p>
      )}
      {listPage && listPage.items.length > 0 && (
        <>
          <ul className="grid grid-cols-3 gap-2 tablet:grid-cols-4">
            {listPage.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-label={item.originalName}
                  title={item.originalName}
                  onClick={() => onSelect(item)}
                  className="border-border bg-bg-subtle block aspect-square w-full overflow-hidden rounded-md border"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 원본 썸네일, 최적화 대상 아님 */}
                  <img src={item.url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
          <PageControls
            page={listPage.page}
            totalPages={listPage.totalPages}
            busy={list.isPlaceholderData}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}
