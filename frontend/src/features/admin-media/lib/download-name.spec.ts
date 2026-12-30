import { describe, expect, it } from 'vitest';

/**
 * M4-U8a ① 선작성: 다운로드 파일 이름 (지시서 동작 규약 13).
 * 원래 이름에서 확장자만 저장된 파일(url)의 확장자로 바꾼다. 확장자가 같으면(대소문자 무시) 원래 이름 그대로다.
 */

type Input = { originalName: string; url: string };
type DownloadNameOf = (input: Input) => string;

async function load(): Promise<DownloadNameOf> {
  const path = './download-name';
  return ((await import(/* @vite-ignore */ path)) as { downloadNameOf: DownloadNameOf })
    .downloadNameOf;
}

const WEBP_URL = '/uploads/2026/12/42-photo.webp';

describe('downloadNameOf (규약 13)', () => {
  it.each([
    ['photo.JPG', WEBP_URL, 'photo.webp'],
    ['photo.jpeg', WEBP_URL, 'photo.webp'],
    ['a.b.png', WEBP_URL, 'a.b.webp'],
    ['이름', WEBP_URL, '이름.webp'],
    ['내 사진 (1).PNG', WEBP_URL, '내 사진 (1).webp'],
    ['한글 이름 #1 100%.JPG', WEBP_URL, '한글 이름 #1 100%.webp'],
    ['a%20b#c.png', WEBP_URL, 'a%20b#c.webp'],
    ['한글 #제목', WEBP_URL, '한글 #제목.webp'],
  ])('이미지 "%s" + %s → "%s"', async (originalName, url, expected) => {
    const downloadNameOf = await load();

    expect(downloadNameOf({ originalName, url })).toBe(expected);
  });

  it.each([
    ['photo.webp', WEBP_URL],
    ['PHOTO.WEBP', WEBP_URL],
    ['Photo.WebP', WEBP_URL],
  ])('확장자가 같으면(대소문자 무시) 원래 이름 "%s" 그대로다', async (originalName, url) => {
    const downloadNameOf = await load();

    expect(downloadNameOf({ originalName, url })).toBe(originalName);
  });

  it('GIF는 저장된 파일도 GIF이므로 이름이 그대로고, 다른 확장자로 올렸으면 .gif로 바뀐다', async () => {
    const downloadNameOf = await load();
    const url = '/uploads/2026/12/7-anim.gif';

    expect(downloadNameOf({ originalName: 'anim.gif', url })).toBe('anim.gif');
    expect(downloadNameOf({ originalName: 'anim.GIF', url })).toBe('anim.GIF');
    expect(downloadNameOf({ originalName: 'anim.png', url })).toBe('anim.gif');
  });

  it('PDF는 그대로고, 확장자가 없으면 .pdf를 붙인다', async () => {
    const downloadNameOf = await load();
    const url = '/uploads/2026/12/9-resume.pdf';

    expect(downloadNameOf({ originalName: 'resume.pdf', url })).toBe('resume.pdf');
    expect(downloadNameOf({ originalName: '이력서.PDF', url })).toBe('이력서.PDF');
    expect(downloadNameOf({ originalName: '이력서', url })).toBe('이력서.pdf');
  });
});
