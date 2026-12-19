import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cachedFifthPreview, cachedTunnelPreview, loadTunnelPreview, tunnelPreviewUrl } from './compression-space/fifth-preview-cache';

type Entry = { id: string; image: string; title: string };

export default function ArchiveDetailImage({ entry, title }: { entry: Entry; title: string }) {
  const ready = cachedTunnelPreview(entry) ?? cachedFifthPreview(entry);
  const [src, setSrc] = useState(() => ready?.src ?? tunnelPreviewUrl(entry));
  const [zoomSrc, setZoomSrc] = useState(() => entry.image || ready?.src || tunnelPreviewUrl(entry));
  const [orientation, setOrientation] = useState<'landscape' | 'portrait' | 'square'>('square');
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let live = true;
    setZoomed(false);
    setZoomSrc(entry.image || ready?.src || tunnelPreviewUrl(entry));
    if (entry.image) {
      loadTunnelPreview(entry).then(preview => {
        if (live) setSrc(preview.src);
      }).catch(() => {});
    }
    return () => { live = false; };
  }, [entry]);

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setZoomed(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoomed]);

  if (!src) return null;

  return <>
    <div className="archive-detail-image-stage" data-orientation={orientation}>
      <img
        className="archive-detail-image-backdrop"
        src={src}
        alt=""
        aria-hidden="true"
        decoding="async"
      />
      <button
        type="button"
        className="archive-detail-image-trigger"
        onClick={() => setZoomed(true)}
        aria-label={`点击放大查看 ${title}`}
      >
        <img
          className="archive-detail-image-main"
          src={src}
          alt={title}
          loading="eager"
          onLoad={event => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (!naturalWidth || !naturalHeight) return;
            const ratio = naturalWidth / naturalHeight;
            setOrientation(ratio > 1.05 ? 'landscape' : ratio < 0.95 ? 'portrait' : 'square');
          }}
        />
      </button>
    </div>
    {zoomed && typeof document !== 'undefined' && createPortal(
      <div
        className="archive-image-lightbox"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} 大图预览`}
        onClick={() => setZoomed(false)}
      >
        <button
          type="button"
          className="archive-image-lightbox-close"
          onClick={event => { event.stopPropagation(); setZoomed(false); }}
          aria-label="关闭大图预览"
        >
          ×
        </button>
        <img
          className="archive-image-lightbox-img"
          src={zoomSrc || src}
          alt={title}
          onError={() => { if (zoomSrc !== src) setZoomSrc(src); }}
          onClick={() => setZoomed(false)}
        />
      </div>,
      document.body
    )}
  </>;
}
