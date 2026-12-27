'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Prose } from '@/lib/markdown/Prose';
import { renderPreview, type PreviewFailure } from '@/lib/markdown-preview/render-preview';
import { fieldsFromDetail, type AdminCategory, type AdminPostDetail } from '../lib/editor-fields';
import { isSignedOutFailure } from '../lib/error-messages';
import { CATEGORY_QUERY_KEY, fetchAdminCategories } from '@/lib/categories/category-api';
import { fetchPostDetail, PostApiError } from '../lib/post-api';

// 관리자 미리보기 페이지 (지시서 M3-11 규약 13). 작업본이 있으면 작업본, 없으면 공개본(또는 초안) 내용을
// 공개 상세와 같은 순서(제목·카테고리·커버·본문·태그)로 그린다. 본문은 에디터와 같은 서버 액션으로 렌더한다.
// 관리자 화면이라 공개 사이트의 복사 방지(ProtectedShell)·조회수 기록은 쓰지 않는다.

const HTTP_NOT_FOUND = 404;
const CATEGORY_STALE_MS = 5 * 60_000;

const FAILURE_MESSAGES: Record<PreviewFailure | 'error', string> = {
  unauthorized: '로그인이 만료되어 본문을 그리지 못했습니다. 새로고침해 다시 로그인해 주세요.',
  too_large: '글이 너무 길어 본문을 그릴 수 없습니다.',
  error: '본문을 그리지 못했습니다. 잠시 후 다시 시도해 주세요.',
};

type BodyState =
  { kind: 'loading' } | { kind: 'rendered'; node: ReactNode } | { kind: 'failed'; message: string };

function RenderedBody({ markdown }: { markdown: string }) {
  const [body, setBody] = useState<BodyState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    renderPreview(markdown).then(
      (result) => {
        if (cancelled) return;
        setBody(
          result.ok
            ? { kind: 'rendered', node: result.node }
            : { kind: 'failed', message: FAILURE_MESSAGES[result.reason] },
        );
      },
      () => {
        if (!cancelled) setBody({ kind: 'failed', message: FAILURE_MESSAGES.error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [markdown]);

  if (body.kind === 'rendered') return <Prose>{body.node}</Prose>;
  return (
    <p role="status" className="text-b4 text-muted">
      {body.kind === 'failed' ? body.message : '본문을 그리고 있습니다…'}
    </p>
  );
}

function PreviewArticle({
  detail,
  categories,
}: {
  detail: AdminPostDetail;
  categories: AdminCategory[];
}) {
  const content = fieldsFromDetail(detail);
  const category = categories.find((item) => item.id === content.categoryId);
  const source = detail.draft ? '작업본' : '공개본';

  return (
    <article className="mx-auto flex w-full max-w-200 flex-col gap-8">
      <p className="bg-primary-soft text-primary-text text-b5-medium self-start rounded-md px-3 py-1.5">
        미리보기 · {source}
      </p>
      <header className="flex flex-col items-start gap-4">
        <h1 className="text-h1 text-strong wrap-anywhere">{content.title}</h1>
        {category && (
          <Badge variant="solid" size="lg">
            {category.name}
          </Badge>
        )}
      </header>
      {content.coverImageUrl && (
        // 관리자 미리보기는 공개 상세와 같은 일반 <img>를 쓴다(/uploads는 Next 최적화 대상이 아니다).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={content.coverImageUrl}
          alt=""
          className="aspect-[800/462] w-full rounded-lg object-cover"
        />
      )}
      <RenderedBody markdown={content.contentMd} />
      {content.tags.length > 0 && (
        <ul aria-label="태그" className="flex flex-wrap gap-2">
          {content.tags.map((tag) => (
            <li key={tag}>
              <Badge variant="soft">#{tag}</Badge>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function PostPreview({ postId }: { postId: number }) {
  const detail = useQuery({
    queryKey: ['admin', 'posts', 'detail', postId],
    queryFn: () => fetchPostDetail(postId),
  });
  // 카테고리 이름은 관리자 카테고리 목록에서 찾는다(글에는 id만 있다). 글과 함께 바로 요청한다.
  const categories = useQuery({
    queryKey: CATEGORY_QUERY_KEY,
    queryFn: fetchAdminCategories,
    staleTime: CATEGORY_STALE_MS,
  });

  if (detail.data) {
    return <PreviewArticle detail={detail.data} categories={categories.data ?? []} />;
  }

  const missing = detail.error instanceof PostApiError && detail.error.status === HTTP_NOT_FOUND;
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-h1 text-strong">미리보기</h1>
      {detail.isPending && (
        <p aria-live="polite" className="text-b4 text-muted">
          글을 불러오고 있습니다…
        </p>
      )}
      {missing && <p className="text-b4 text-muted">글을 찾을 수 없습니다.</p>}
      {detail.isError && !missing && !isSignedOutFailure(detail.error) && (
        <p role="alert" className="text-b4 text-danger">
          글을 불러오지 못했습니다. 새로고침해 주세요.
        </p>
      )}
    </section>
  );
}
