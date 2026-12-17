'use client';
import {useEffect} from 'react';
import type {CSSProperties, AnimationEvent as ReactAnimationEvent} from 'react';
import type {Case} from './model';
import ArchiveDetailContent from '../ArchiveDetailContent';
import ArchiveDetailImage from '../ArchiveDetailImage';
import { archiveDisplayTitle } from '../archive-display-title';

type Entry = Pick<Case, 'id' | 'title' | 'category' | 'categoryLabel' | 'description' | 'year' | 'image' | 'tags' | 'author' | 'catalogueNumber'> & { medium?: string; tunnelType?: string; tunnelTypes?: string[]; reference?: string };
type DetailPhase = 'opening'|'open'|'closing';
export function WallLightSwitch({ lightsOff, onToggle }: { lightsOff: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`wall-light-switch${lightsOff ? ' is-off' : ''}`}
      aria-label={lightsOff ? 'LIGHT OFF，点击开灯' : 'LIGHT ON，点击关灯'} aria-pressed={lightsOff}
      onClick={onToggle}>
      <svg className="light-switch-lamp" viewBox="0 0 18 20" fill="none" stroke="currentColor"
        strokeWidth="1" strokeLinecap="butt" strokeLinejoin="miter" aria-hidden="true" focusable="false">
        <path d="M9 1V6H5L1.5 12H16.5L13 6H12" />
        <path d="M6.5 12a2.5 2.5 0 0 0 5 0" />
        {!lightsOff && <path className="light-switch-rays" d="M9 16.5V19M4.5 15.5L2.5 17.5M13.5 15.5L15.5 17.5" />}
      </svg>
    </button>
  );
}

export function WallFlashlightSwitch({
  enabled,
  lightsOff,
  onToggle,
}: {
  enabled: boolean;
  lightsOff: boolean;
  onToggle: () => void;
}) {
  return (
    <button type="button" className={`wall-light-switch wall-flashlight-switch${lightsOff ? ' is-off' : ''}`}
      aria-label={enabled ? '手电筒已开启，点击关闭' : '手电筒已关闭，点击开启'} aria-pressed={enabled}
      onClick={onToggle}>
      <svg className="light-switch-lamp flashlight-switch-icon" viewBox="0 0 24 14" fill="none" stroke="currentColor"
        strokeWidth="1" strokeLinecap="butt" strokeLinejoin="miter" aria-hidden="true" focusable="false">
        <path d="M2 5H11V9H2Z" />
        <path d="M5 5V3H8V5" />
        <path d="M11 4L17 2V12L11 10Z" />
        {enabled && <path className="light-switch-rays" d="M19 3L23 1M19 7H24M19 11L23 13" />}
      </svg>
    </button>
  );
}


export function ArchiveDetailCard({
  entry,
  phase,
  origin,
  onClose,
  onAnimationEnd,
  theme,
}: {
  entry: Entry;
  phase: DetailPhase;
  origin: { x: number; y: number };
  onClose: () => void;
  onAnimationEnd: (event: ReactAnimationEvent<HTMLElement>) => void;
  theme?: 'day'|'night';
}) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const title = archiveDisplayTitle(entry.title);
  const cardStyle = {
    '--archive-origin-x': `${origin.x}px`,
    '--archive-origin-y': `${origin.y}px`,
  } as CSSProperties;
  return (
    <div className={`archive-detail-layer is-${phase}`} data-detail-theme={theme}>
      <button
        type="button"
        className="archive-detail-backdrop"
        onClick={onClose}
        aria-label="关闭档案卡"
      />
      <aside
        className="archive-detail-card"
        style={cardStyle}
        role="dialog"
        aria-modal="true"
        aria-label={`${title} 档案资料`}
        onAnimationEnd={onAnimationEnd}
      >
        <figure className="archive-detail-visual">
          {entry.image ? (
            <ArchiveDetailImage key={entry.id+entry.image} entry={entry} title={title} />
          ) : (
            <span className="archive-image-missing" aria-hidden="true" />
          )}
        </figure>
        <div className="archive-detail-copy">
          <button
            type="button"
            className="archive-detail-close"
            onClick={onClose}
            aria-label="关闭档案卡"
          >
            ×
          </button>
          <ArchiveDetailContent entry={entry} variant="card" />
        </div>
      </aside>
    </div>
  );
}



