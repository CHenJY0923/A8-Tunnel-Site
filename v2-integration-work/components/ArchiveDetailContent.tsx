import type { CSSProperties } from 'react';
import './archive-detail-content.css';
import { archiveDisplayTitle } from './archive-display-title';

type DetailEntry = {
  id: string;
  title: string;
  catalogueNumber?: string;
  category?: string;
  categoryLabel?: string;
  author?: string;
  year?: string;
  medium?: string;
  tags?: string[];
  tunnelType?: string;
  tunnelTypes?: string[];
  description?: string;
  reference?: string;
};

const CATEGORY_NAMES: Record<string, string> = {
  E1: '入口',
  MM: '隧道-毫米',
  M: '隧道-米',
  KM: '隧道-千米',
  LY: '隧道-光年',
  E2: '出口',
};

export default function ArchiveDetailContent({ entry, variant }: {
  entry: DetailEntry;
  variant: 'search' | 'card';
}) {
  const search = variant === 'search';
  const reveal = search ? 'search-detail-reveal' : 'archive-detail-reveal';
  const step = (index: number) => ({ [search ? '--step' : '--reveal-step']: index }) as CSSProperties;
  const fields = [
    ['编号', entry.catalogueNumber || entry.id],
    ['年代', entry.year],
    ['类型', CATEGORY_NAMES[entry.category ?? ''] || entry.categoryLabel],
    ['作者', entry.author],
    ['媒介', entry.medium],
    ['标签', entry.tags?.join(' · ')],
    ['隧道类型', entry.tunnelTypes?.length ? entry.tunnelTypes.join(' · ') : entry.tunnelType],
  ];
  const reference = entry.reference?.trim();
  return <div className="case-detail-content">
    <div className={reveal} style={step(0)}>
      <span className="case-detail-eyebrow" lang="en">TUNNEL ARCHIVE / ENTRY</span>
      <h2 className={search ? undefined : 'archive-detail-id'}>{archiveDisplayTitle(entry.title)}</h2>
    </div>
    <dl className={search ? undefined : 'archive-detail-facts'}>
      {fields.map(([label, value], index) => <div className={reveal} style={step(index + 1)} key={label}>
        <dt>{label}</dt><dd>{value?.trim() || '—'}</dd>
      </div>)}
    </dl>
    <section className={reveal + (search ? '' : ' archive-detail-description')} style={step(fields.length + 1)}>
      <h3>介绍</h3><p>{entry.description?.trim() || '—'}</p>
    </section>
    {reference && /^https?:\/\//i.test(reference) && <a className={reveal + ' case-detail-reference'}
      style={step(fields.length + 2)} href={reference} target="_blank" rel="noopener noreferrer">
      查看资料来源 ↗
    </a>}
  </div>;
}
