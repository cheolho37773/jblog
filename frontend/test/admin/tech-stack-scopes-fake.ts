// M4-09c 관리자 기술스택 화면 컴포넌트 테스트 도구: About용·프로젝트용 두 목록을 따로 가진 가짜 API.
// - GET은 ?scope=, POST·순서 PATCH는 본문 scope로 목록을 고른다. 요청마다 받은 scope를 기록한다(쿼리·본문 모두).
// - id별 PATCH·DELETE는 어느 목록에 있는 기술인지 id로 찾는다(두 목록의 id는 겹치지 않는다).
// - 응답을 붙잡거나 바꾸려면 on* 훅을 쓴다. vi.mock(next/navigation)은 각 spec 파일에 둔다.
import { emptyResponse, errorResponse, jsonResponse, type RecordedCall } from './browser-mocks';

export type Scope = 'ABOUT' | 'PROJECT';

export type TechStack = {
  id: number;
  name: string;
  slug: string;
  iconKey: string;
  category: string | null;
  showOnHome: boolean;
  sortOrder: number;
  projectCount: number;
};

export const LIST_PATH = '/api/admin/tech-stacks';
export const ORDER_PATH = '/api/admin/tech-stacks/order';
const ORIGIN = 'http://localhost:3000';

export const makeStack = (
  id: number,
  [name, slug, iconKey]: [string, string, string],
  extra: Partial<TechStack> = {},
): TechStack => ({
  id,
  name,
  slug,
  iconKey,
  category: null,
  showOnHome: true,
  sortOrder: id % 100,
  projectCount: 0,
  ...extra,
});

/** About 목록(id 1~3)과 프로젝트 목록(id 101~103)은 이름도 다르다. 한 화면의 값이 다른 화면에 새면 바로 드러난다. */
export const seedAbout = (): TechStack[] => [
  makeStack(1, ['About TypeScript', 'about-typescript', 'typescript'], { sortOrder: 0 }),
  makeStack(2, ['About React', 'about-react', 'react'], { sortOrder: 1 }),
  makeStack(3, ['About Docker', 'about-docker', 'docker'], { sortOrder: 2, showOnHome: false }),
];
export const seedProject = (): TechStack[] => [
  makeStack(101, ['Project Java', 'project-java', 'java'], { sortOrder: 0, projectCount: 2 }),
  makeStack(102, ['Project Spring', 'project-spring', 'spring'], { sortOrder: 1 }),
  makeStack(103, ['Project Redis', 'project-redis', 'redis'], { sortOrder: 2, projectCount: 1 }),
];

type Reply = (call: RecordedCall) => Response | Promise<Response>;

export const bodyOf = (call: RecordedCall) =>
  JSON.parse(call.body ?? '{}') as Record<string, unknown>;
const queryOf = (call: RecordedCall) => new URL(call.path, ORIGIN).searchParams;

export const conflict = (code: string, extra: Record<string, unknown> = {}): Response =>
  jsonResponse(409, {
    statusCode: 409,
    code,
    message: code,
    path: '/',
    timestamp: new Date(0).toISOString(),
    ...extra,
  });

export class FakeTechStackScopes {
  lists: Record<Scope, TechStack[]>;
  /** GET ?scope= 로 받은 값, POST·순서 PATCH 본문 scope로 받은 값을 요청 순서대로 모은다. */
  seenScopes: { method: string; path: string; scope: unknown }[] = [];
  onList: Partial<Record<Scope, Reply>> = {};
  onCreate: Partial<Record<Scope, Reply>> = {};
  onOrder: Partial<Record<Scope, Reply>> = {};
  onUpdate: Reply | undefined;
  onDelete: Reply | undefined;

  constructor(about: TechStack[] = seedAbout(), project: TechStack[] = seedProject()) {
    this.lists = { ABOUT: about, PROJECT: project };
  }

  handle(call: RecordedCall): Response | Promise<Response> {
    const { pathname } = new URL(call.path, ORIGIN);
    if (pathname === LIST_PATH) return this.handleCollection(call);
    if (pathname === ORDER_PATH && call.method === 'PATCH') return this.handleOrder(call);
    const id = Number(/^\/api\/admin\/tech-stacks\/(\d+)$/.exec(pathname)?.[1]);
    return id ? this.handleItem(id, call) : errorResponse(500, 'UNPLANNED');
  }

  private scopeOf(raw: unknown): Scope | undefined {
    return raw === 'ABOUT' || raw === 'PROJECT' ? raw : undefined;
  }

  private handleCollection(call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'GET') {
      const raw = queryOf(call).get('scope');
      this.seenScopes.push({ method: 'GET', path: call.path, scope: raw });
      const scope = this.scopeOf(raw);
      if (!scope) return errorResponse(400, 'VALIDATION_FAILED');
      const custom = this.onList[scope];
      return custom ? custom(call) : jsonResponse(200, this.lists[scope]);
    }
    if (call.method === 'POST') {
      const raw = bodyOf(call).scope;
      this.seenScopes.push({ method: 'POST', path: call.path, scope: raw });
      const scope = this.scopeOf(raw);
      if (!scope) return errorResponse(400, 'VALIDATION_FAILED');
      const custom = this.onCreate[scope];
      return custom ? custom(call) : this.create(scope, call);
    }
    return errorResponse(500, 'UNPLANNED');
  }

  private handleOrder(call: RecordedCall): Response | Promise<Response> {
    const raw = bodyOf(call).scope;
    this.seenScopes.push({ method: 'PATCH', path: call.path, scope: raw });
    const scope = this.scopeOf(raw);
    if (!scope) return errorResponse(400, 'VALIDATION_FAILED');
    const custom = this.onOrder[scope];
    return custom ? custom(call) : this.reorder(scope, call);
  }

  private handleItem(id: number, call: RecordedCall): Response | Promise<Response> {
    if (call.method === 'PATCH') return this.onUpdate ? this.onUpdate(call) : this.update(id, call);
    if (call.method === 'DELETE') return this.onDelete ? this.onDelete(call) : this.remove(id);
    return errorResponse(500, 'UNPLANNED');
  }

  private create(scope: Scope, call: RecordedCall): Response {
    const body = bodyOf(call);
    const all = [...this.lists.ABOUT, ...this.lists.PROJECT];
    const created = makeStack(
      Math.max(0, ...all.map((item) => item.id)) + 1,
      [String(body.name), String(body.slug ?? `auto-${all.length + 1}`), String(body.iconKey)],
      { showOnHome: body.showOnHome !== false, sortOrder: this.lists[scope].length },
    );
    this.lists[scope] = [...this.lists[scope], created];
    return jsonResponse(201, created);
  }

  private update(id: number, call: RecordedCall): Response {
    const patch = bodyOf(call);
    for (const scope of ['ABOUT', 'PROJECT'] as const) {
      this.lists[scope] = this.lists[scope].map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      );
    }
    const found = [...this.lists.ABOUT, ...this.lists.PROJECT].find((item) => item.id === id);
    return found ? jsonResponse(200, found) : errorResponse(404, 'TECH_STACK_NOT_FOUND');
  }

  private reorder(scope: Scope, call: RecordedCall): Response {
    const ids = bodyOf(call).ids as number[];
    this.lists[scope] = ids.map((id, index) => ({
      ...this.lists[scope].find((item) => item.id === id)!,
      sortOrder: index,
    }));
    return jsonResponse(200, this.lists[scope]);
  }

  private remove(id: number): Response {
    this.lists.ABOUT = this.lists.ABOUT.filter((item) => item.id !== id);
    this.lists.PROJECT = this.lists.PROJECT.filter((item) => item.id !== id);
    return emptyResponse(204);
  }
}
