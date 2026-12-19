'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Menu, X } from 'lucide-react';
import { useTunnelNight } from './tunnel-theme';
import './site-sidebar-nav.css';

export type NavSection = 'home' | 'search' | 'dimension' | 'intro';

// Shared lightweight store for the 导言 (Intro) view so any route can open/close it.
const introListeners = new Set<() => void>();
let introOpenState = false;
function subscribeIntro(listener: () => void) {
  introListeners.add(listener);
  return () => { introListeners.delete(listener); };
}
export function setSiteIntroOpen(open: boolean) {
  if (introOpenState === open) return;
  introOpenState = open;
  for (const listener of introListeners) listener();
}
export function useSiteIntroOpen() {
  return useSyncExternalStore(subscribeIntro, () => introOpenState, () => false);
}

type Props = {
  active: NavSection;
  disabled?: boolean;
  onHome?: () => void;
  onDimension?: () => void;
  onInteract?: () => void;
  className?: string;
};

const BASE = import.meta.env.BASE_URL;

export default function SiteSidebarNav({
  active,
  disabled = false,
  onHome,
  onDimension,
  onInteract,
  className,
}: Props) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const closeTimer = useRef(0);
  const night = useTunnelNight(true);
  const introOpen = useSiteIntroOpen();
  const current: NavSection = introOpen ? 'intro' : active;
  const theme = night ? 'night' : 'day';
  const isOpen = hovered || pinned;

  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = 0;
    }
  }, []);

  const closeAll = useCallback(() => {
    clearCloseTimer();
    setPinned(false);
    setHovered(false);
  }, [clearCloseTimer]);

  const handleHoverEnter = useCallback(() => {
    if (disabled) return;
    clearCloseTimer();
    setHovered(true);
    onInteract?.();
  }, [clearCloseTimer, disabled, onInteract]);

  const handleHoverLeave = useCallback(() => {
    clearCloseTimer();
    closeTimer.current = window.setTimeout(() => {
      setHovered(false);
      closeTimer.current = 0;
    }, 150);
  }, [clearCloseTimer]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeAll();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [closeAll, isOpen]);

  const stop = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };

  const handleHomeClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    setSiteIntroOpen(false);
    closeAll();
    if (onHome) {
      event.preventDefault();
      onHome();
    }
  };

  const handleSearchClick = () => {
    setSiteIntroOpen(false);
    closeAll();
  };

  const handleDimensionClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    setSiteIntroOpen(false);
    closeAll();
    if (onDimension) {
      event.preventDefault();
      onDimension();
    }
  };

  const handleIntroClick = () => {
    setSiteIntroOpen(true);
    closeAll();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <button
        type="button"
        className={`site-sidebar-trigger${isOpen ? ' is-hidden' : ''}${pinned ? ' is-pinned' : ''}${className ? ' ' + className : ''}`}
        data-theme={theme}
        aria-label="展开导航菜单"
        aria-expanded={isOpen}
        aria-pressed={pinned}
        aria-controls="site-sidebar-drawer"
        aria-hidden={isOpen}
        tabIndex={isOpen ? -1 : 0}
        disabled={disabled}
        onPointerEnter={handleHoverEnter}
        onPointerLeave={handleHoverLeave}
        onPointerDown={stop}
        onWheel={stop}
        onClick={(e) => {
          e.stopPropagation();
          clearCloseTimer();
          setPinned(true);
          setHovered(true);
        }}
      >
        <Menu aria-hidden="true" />
      </button>

      <button
        type="button"
        className={`site-sidebar-backdrop${isOpen ? ' is-open' : ''}${pinned ? ' is-pinned' : ''}`}
        data-theme={theme}
        tabIndex={pinned ? 0 : -1}
        aria-hidden={!pinned}
        aria-label="关闭导航菜单"
        onPointerDown={stop}
        onWheel={stop}
        onClick={(e) => {
          e.stopPropagation();
          closeAll();
        }}
      />

      <aside
        id="site-sidebar-drawer"
        className={`site-sidebar-drawer${isOpen ? ' is-open' : ''}${pinned ? ' is-pinned' : ''}`}
        data-theme={theme}
        aria-label="主导航"
        aria-hidden={!isOpen}
        onPointerEnter={handleHoverEnter}
        onPointerLeave={handleHoverLeave}
        onPointerDown={stop}
        onPointerMove={stop}
        onWheel={stop}
        onClick={(e) => {
          e.stopPropagation();
          if (!pinned) setPinned(true);
        }}
      >
        <div className="site-sidebar-header">
          <p className="site-sidebar-brand">TUNNEL.ZIP</p>
          <button
            type="button"
            className="site-sidebar-close"
            aria-label="收起导航菜单"
            onClick={(e) => {
              e.stopPropagation();
              closeAll();
            }}
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <nav className="site-sidebar-list" aria-label="页面导航">
          <a
            href={BASE}
            className={`site-sidebar-item${current === 'home' ? ' is-active' : ''}`}
            aria-current={current === 'home' ? 'page' : undefined}
            onClick={handleHomeClick}
          >
            <span>首页</span>
            <span className="site-sidebar-item-en" lang="en">HOME</span>
          </a>

          <a
            href={BASE + 'search/'}
            className={`site-sidebar-item${current === 'search' ? ' is-active' : ''}`}
            aria-current={current === 'search' ? 'page' : undefined}
            onClick={handleSearchClick}
          >
            <span>检索</span>
            <span className="site-sidebar-item-en" lang="en">SEARCH</span>
          </a>

          <a
            href={BASE + '?view=dimension'}
            className={`site-sidebar-item${current === 'dimension' ? ' is-active' : ''}`}
            aria-current={current === 'dimension' ? 'page' : undefined}
            onClick={handleDimensionClick}
          >
            <span>维度</span>
            <span className="site-sidebar-item-en" lang="en">DIMENSION</span>
          </a>

          <button
            type="button"
            className={`site-sidebar-item${current === 'intro' ? ' is-active' : ''}`}
            aria-current={current === 'intro' ? 'page' : undefined}
            onClick={handleIntroClick}
          >
            <span>导言</span>
            <span className="site-sidebar-item-en" lang="en">PREFACE</span>
          </button>
        </nav>
      </aside>
    </>,
    document.body,
  );
}
