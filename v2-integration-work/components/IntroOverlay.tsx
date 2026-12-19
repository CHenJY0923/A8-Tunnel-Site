'use client';
import { useEffect } from 'react';
import { useTunnelNight } from './tunnel-theme';
import { setSiteIntroOpen, useSiteIntroOpen } from './SiteSidebarNav';
import './site-sidebar-nav.css';

export default function IntroOverlay() {
  const open = useSiteIntroOpen();
  const night = useTunnelNight(true);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSiteIntroOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <section
      className="site-intro-overlay"
      data-theme={night ? 'night' : 'day'}
      role="dialog"
      aria-modal="true"
      aria-label="导言"
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="site-intro-inner">
        <header className="site-intro-head">
          <h1 className="site-intro-title">导言</h1>
          <p className="site-intro-en-title" lang="en">Introduction</p>
        </header>

        <div className="site-intro-body">
          <div className="site-intro-zh">
            <p>
              隧道连接两端，将漫长的距离折叠成一次短暂的通过。当我们从入口走向出口，途中那些关于建造、身体与土地的故事，也往往随着速度隐入黑暗。
            </p>
            <p>
              《隧道.zip》是一座围绕“隧道”意象建立的跨媒介空间档案，收录了来自文学、电影、建筑、工程、艺术与科学想象中的 226 个案例。从毫米、米、千米到光年，我们将隧道看作一个被压缩的空间，观察人类如何借由一条狭长、幽暗或不可见的通道，跨越物理阻隔、心理边界与时间尺度。
            </p>
            <p>
              当目光不再只追随出口，隧道之中，或许还有另一重天地。
            </p>
          </div>

          <div className="site-intro-en" lang="en">
            <p>
              Tunnels connect two ends, folding a long distance into a brief passage. As we travel from entrance to exit, the stories of construction, the body, and the land often disappear into the darkness along the way.
            </p>
            <p>
              《Tunnnnnel.zip》 is a cross-media spatial archive built around the image of the tunnel, gathering 226 cases from literature, film, architecture, engineering, art, and scientific imagination. From millimeters to meters, kilometers to light-years, it treats the tunnel as a compressed space to observe how we cross physical barriers, psychological boundaries, and scales of time.
            </p>
            <p>
              When we stop looking only toward the exit, we may discover another world within the tunnel itself.
            </p>
          </div>
        </div>
      </div>

      <footer className="site-intro-slogan" aria-label="标语">
        <p className="site-intro-slogan-zh">此间之外，别有洞天</p>
        <p className="site-intro-slogan-en" lang="en">
          <span className="site-intro-slogan-line" aria-hidden="true" />
          <span>Beyond This Passage, Another World</span>
        </p>
      </footer>
    </section>
  );
}
