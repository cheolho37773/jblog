// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, dynamic } from '@/app/healthz/route';

// MD1-03: /healthz는 backend·외부 호출 없이 프로세스가 살아 있음만 알린다(프론트 §4).

describe('GET /healthz', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('200과 JSON {status:"ok"}를 돌려준다', async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('Cache-Control이 no-store이다', async () => {
    const response = await GET();

    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('요청마다 실행되도록 force-dynamic이다', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('backend 등 어떤 fetch도 호출하지 않는다', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await GET();

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
