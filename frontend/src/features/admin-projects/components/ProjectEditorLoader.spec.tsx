import { act, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockLocation, type LocationMock } from '../../../../test/admin/browser-mocks';

/**
 * M4-10b ① 선작성: 편집 화면 동적 불러오기 ProjectEditorLoader (지시서 동작 규약 21·28).
 * 편집 화면 본체는 모의한다. 정적으로 가져오지 않는지는 prod E2E(받은 청크)와 아래 소스 검사가 본다.
 */

vi.mock('./ProjectEditor', async () => {
  const { useState } = await import('react');
  let mounted = 0;
  return {
    ProjectEditor: ({ projectId }: { projectId: number | 'new' }) => {
      const [instance] = useState(() => (mounted += 1));
      return (
        <p data-testid="project-editor-mock" data-instance={instance}>
          {`ProjectEditor:${typeof projectId}:${String(projectId)}`}
        </p>
      );
    },
  };
});

type Loader = ComponentType<{ projectId: number | 'new' }>;

async function loadLoader(): Promise<Loader> {
  const path = './ProjectEditorLoader';
  const loaded = (await import(/* @vite-ignore */ path)) as { ProjectEditorLoader: Loader };
  return loaded.ProjectEditorLoader;
}

let location: LocationMock | undefined;
afterEach(() => location?.restore());

const shown = () => screen.findByTestId('project-editor-mock');

async function open(path: string, projectId: number | 'new') {
  location = mockLocation(path);
  const Loader = await loadLoader();
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<Loader projectId={projectId} />);
  });
  return { Loader, view };
}

describe('ProjectEditorLoader', () => {
  it('받은 id를 그대로 넘긴다', async () => {
    await open('/admin/projects/12', 12);

    expect(await shown()).toHaveTextContent('ProjectEditor:number:12');
  });

  it('새 프로젝트 주소에서는 "new"다', async () => {
    await open('/admin/projects/new', 'new');

    expect(await shown()).toHaveTextContent('ProjectEditor:string:new');
  });

  it('뒤로가기로 new 화면이 복원됐는데 주소가 이미 /admin/projects/<id>면 그 프로젝트를 연다', async () => {
    await open('/admin/projects/101', 'new');

    expect(await shown()).toHaveTextContent('ProjectEditor:number:101');
  });

  it('첫 저장으로 주소가 바뀐 뒤 다시 그려도 열려 있는 편집기를 다시 마운트하지 않는다', async () => {
    const { Loader, view } = await open('/admin/projects/new', 'new');
    const before = (await shown()).dataset.instance;
    location?.restore();
    location = mockLocation('/admin/projects/101');

    await act(async () => view.rerender(<Loader projectId="new" />));

    expect((await shown()).dataset.instance).toBe(before);
    expect(await shown()).toHaveTextContent('ProjectEditor:string:new');
  });

  it('다른 프로젝트로 바뀌면 새로 마운트한다(이전 입력이 남지 않는다)', async () => {
    const { Loader, view } = await open('/admin/projects/12', 12);
    const before = (await shown()).dataset.instance;

    await act(async () => view.rerender(<Loader projectId={13} />));

    expect(await shown()).toHaveTextContent('ProjectEditor:number:13');
    expect((await shown()).dataset.instance).not.toBe(before);
  });
});
