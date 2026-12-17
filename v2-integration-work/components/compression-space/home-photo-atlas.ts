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
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, x, y, width, height, 0, 0, width, height);
  return { image: canvas, aspect: width / height };
}
