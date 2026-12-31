const EXTENSION_PATTERN = /\.([^./]+)$/;

type DownloadNameInput = { originalName: string; url: string };

function extensionOf(name: string): string | undefined {
  return EXTENSION_PATTERN.exec(name)?.[1];
}

/**
 * 내려받을 파일 이름. 올릴 때 이미지는 WebP로 바뀌어 저장되므로, 원래 이름에서 확장자만 저장된 파일(url)의 것으로 바꾼다.
 * 확장자가 같으면(대소문자 무시) 원래 이름을 그대로 둔다. 예: photo.JPG → photo.webp, 이름 → 이름.webp.
 */
export function downloadNameOf({ originalName, url }: DownloadNameInput): string {
  const storedExtension = extensionOf(url);
  if (storedExtension === undefined) return originalName;
  const originalExtension = extensionOf(originalName);
  if (originalExtension?.toLowerCase() === storedExtension.toLowerCase()) return originalName;
  const baseName =
    originalExtension === undefined
      ? originalName
      : originalName.slice(0, -originalExtension.length - 1);
  return `${baseName}.${storedExtension.toLowerCase()}`;
}
