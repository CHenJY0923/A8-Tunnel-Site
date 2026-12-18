import atlasUrl from './home-previews.webp?url';
import rectangles from './home-preview-index.json';

const bounds: Record<string, number[]> = rectangles;
let atlas: Promise<HTMLImageElement> | undefined;
let decodedAtlas: HTMLImageElement | undefined;

export function preloadHomePhotos() {
  if (!atlas) {
    const image = new Image();
    image.src = atlasUrl;
    atlas = image.decode().then(() => (decodedAtlas = image));
  }
  return atlas;
}

export function cachedHomePhoto(id: string) {
  const rectangle = bounds[id];
  if (!rectangle || !decodedAtlas) return null;
  const [x, y, width, height] = rectangle;
  return { image: decodedAtlas, x, y, width, height };
}

export async function homePhoto(id: string) {
  if (!bounds[id]) return null;
  await preloadHomePhotos();
  return cachedHomePhoto(id);
}
