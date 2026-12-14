import { findUploadPaths } from './media-usage.service';

// M3-11b ① 선작성 (지시서 동작 규약 10): 배치 표시가 붙은 이미지와 갤러리 안 이미지도 사용처 경로로 찾는다.
// 배치 표시가 주소 끝에 섞여 `…webp){width=50%` 같은 잘못된 경로가 되지 않는다. 기준 URL은 상대 `/uploads`다.

const BASE_URL = '/uploads';
const find = (contentMd: string): string[] => findUploadPaths({ contentMd }, BASE_URL).sort();
const noBrokenPath = (paths: string[]) => {
  for (const path of paths) expect(path).not.toMatch(/[{}=%\s]|\)/);
};

describe('findUploadPaths: 배치 표시·갤러리', () => {
  it('배치 표시가 붙은 이미지의 경로를 찾는다', () => {
    const paths = find('![설명](/uploads/2026/12/a.webp){width=50% align=left}');

    expect(paths).toEqual(['2026/12/a.webp']);
  });

  it('캡션이 있는 이미지 + 배치 표시', () => {
    const paths = find('![설명](/uploads/2026/12/a.webp "캡션"){width=25%}');

    expect(paths).toEqual(['2026/12/a.webp']);
  });

  it('링크로 감싼 이미지 + 배치 표시', () => {
    const paths = find('[![설명](/uploads/2026/12/a.webp){width=50%}](https://example.com)');

    expect(paths).toEqual(['2026/12/a.webp']);
  });

  it('갤러리 안 이미지 2장과 3장을 모두 찾는다(캡션·배치 표시 포함)', () => {
    const md = [
      ':::gallery',
      '![a](/uploads/2026/12/a.webp)',
      '',
      '![b](/uploads/2026/12/b.webp "캡션"){width=25%}',
      '![c](/uploads/2026/12/c.png)',
      ':::',
    ].join('\n');

    expect(find(md)).toEqual(['2026/12/a.webp', '2026/12/b.webp', '2026/12/c.png']);
  });

  it('성립하지 않는 갤러리(닫는 줄 없음) 안 이미지도 찾는다', () => {
    expect(
      find(':::gallery\n![a](/uploads/2026/12/a.webp)\n![b](/uploads/2026/12/b.webp)'),
    ).toEqual(['2026/12/a.webp', '2026/12/b.webp']);
  });

  it('찾은 경로에 배치 표시 글자({ } = %)나 괄호가 섞이지 않는다', () => {
    const md = [
      '![a](/uploads/2026/12/a.webp){width=50%}',
      '![b](/uploads/2026/12/b.webp){width=33% align=right}',
      '![c](/uploads/2026/12/c.webp){align=left}',
    ].join('\n\n');

    const paths = find(md);

    expect(paths).toHaveLength(3);
    noBrokenPath(paths);
  });

  it('같은 이미지가 배치 표시 유무와 상관없이 여러 번 나와도 한 번만 센다', () => {
    const md = '![a](/uploads/2026/12/a.webp)\n\n![a](/uploads/2026/12/a.webp){width=25%}';

    expect(find(md)).toEqual(['2026/12/a.webp']);
  });

  it('외부 이미지·업로드 밖 주소는 배치 표시가 있어도 사용처가 아니다', () => {
    expect(
      find('![x](https://example.com/a.webp){width=50%}\n\n![y](/images/a.webp){width=25%}'),
    ).toEqual([]);
  });
});
