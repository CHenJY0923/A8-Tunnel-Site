import { useEffect, useState } from 'react';
import { cachedFifthPreview, cachedTunnelPreview, loadTunnelPreview, tunnelPreviewUrl } from './compression-space/fifth-preview-cache';

type Entry = { id: string; image: string; title: string };

export default function ArchiveDetailImage({ entry, title }: { entry: Entry; title: string }) {
  const ready = cachedTunnelPreview(entry) ?? cachedFifthPreview(entry);
  const [src, setSrc] = useState(() => ready?.src ?? tunnelPreviewUrl(entry));
  useEffect(() => {
    let live = true;
    if (entry.image) {
      loadTunnelPreview(entry).then(preview => {
        if (live) setSrc(preview.src);
      }).catch(() => {});
    }
    return () => { live = false; };
  }, [entry]);
  return src ? <img src={src} alt={title} loading="eager" fetchPriority="high" /> : null;
}
