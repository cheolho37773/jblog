import type { Locator } from '@playwright/test';

/**
 * 제목 안에서 "한 줄에 들어가는데도 중간에서 꺾인 단어"를 모아 돌려준다 (한글 단어 단위 줄바꿈 `break-keep` 검사).
 *
 * 꺾인 단어의 폭은 조각(줄마다 하나)의 폭을 모두 더해 꺾이지 않았을 때의 폭으로 잰다.
 * 조각 하나의 폭으로 재면 꺾인 조각은 항상 제목 폭보다 좁아, 한 줄보다 긴 단어도 위반으로 잘못 잡힌다.
 * 한 줄보다 긴 단어(unbroken 폭 > 제목 폭)는 `wrap-anywhere`로 꺾여도 된다.
 * 한 줄에 정확히 들어가는 경계(소수점 오차)도 "들어간다"로 보고 위반으로 센다.
 */
export async function wordsBrokenDespiteFitting(heading: Locator): Promise<string[]> {
  return heading.evaluateAll((headings) => {
    const textNodesOf = (root: Element) => {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
      return nodes;
    };
    const isBrokenFitting = (node: Text, match: RegExpMatchArray, lineWidth: number) => {
      const range = document.createRange();
      range.setStart(node, match.index ?? 0);
      range.setEnd(node, (match.index ?? 0) + match[0].length);
      const fragments = [...range.getClientRects()].filter((rect) => rect.width > 0);
      const lines = new Set(fragments.map((rect) => Math.round(rect.top))).size;
      const unbrokenWidth = fragments.reduce((sum, rect) => sum + rect.width, 0);
      return lines > 1 && unbrokenWidth <= lineWidth;
    };
    return headings.flatMap((element) => {
      const lineWidth = element.getBoundingClientRect().width;
      return textNodesOf(element).flatMap((node) =>
        [...(node.textContent ?? '').matchAll(/\S+/g)]
          .filter((match) => isBrokenFitting(node, match, lineWidth))
          .map((match) => match[0]),
      );
    });
  });
}
