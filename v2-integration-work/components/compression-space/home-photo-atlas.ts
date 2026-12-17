import atlasUrl from './home-previews.webp?inline';
import rectangles from './home-preview-index.json';

const bounds: Record<string, number[]> = rectangles;
let atlas: Promise<HTMLImageElement> | undefined;

export function preloadHomePhotos() {
  if (!atlas) {
    const image = new Image();
    image.src = atlasUrl;
    atlas = image.decode().then(() => image);
  }
  return atlas;
}

export async function homePhoto(id: string) {
  const rectangle = bounds[id];
  if (!rectangle) return null;
  const [x, y, width, height] = rectangle;
  const image = await preloadHomePhotos();
  return { image, x, y, width, height };
}
