type ItemPage<Item> = { items: Item[]; totalItems: number; totalPages: number };

const FIRST_PAGE = 1;

/**
 * 목록 API의 모든 쪽을 차례로 받아 합친다. 서버의 순서와 다른 순서로 골라야 할 때 쓴다.
 * 받는 사이 순서가 밀리면 같은 항목이 두 쪽에 나올 수 있어 id로 한 번만 남긴다.
 */
export async function collectPages<Item extends { id: number | string }>(
  fetchPage: (page: number) => Promise<ItemPage<Item>>,
): Promise<{ items: Item[]; totalItems: number }> {
  const first = await fetchPage(FIRST_PAGE);
  const itemById = new Map(first.items.map((item) => [item.id, item]));
  for (let page = FIRST_PAGE + 1; page <= first.totalPages; page += 1) {
    const next = await fetchPage(page);
    next.items.forEach((item) => itemById.set(item.id, item));
  }
  return { items: [...itemById.values()], totalItems: first.totalItems };
}
