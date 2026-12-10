import type { ReactNode } from 'react';
import { metascoreColor } from '../lib/scores';
import type { Title } from '../lib/types';

export function Poster({ t, w, h, children }: { t: Title | { poster_url: string | null; title: string }; w?: number; h?: number; children?: ReactNode }) {
  return (
    <div className="poster" style={w ? { width: w, height: h } : undefined}>
      {t.poster_url ? <img src={t.poster_url} alt="" loading="lazy" /> : <span className="poster-fallback">{t.title}</span>}
      {children}
    </div>
  );
}

export function Metascore({ v, size = 'md', game = false }: { v: number | null; size?: 'sm' | 'md'; game?: boolean }) {
  const c = metascoreColor(v, game);
  return (
    <span className={'mc mc-' + size} style={{ background: c ?? 'var(--surface2)', color: c ? '#17161A' : 'var(--muted)' }} aria-label={'Metascore ' + (v ?? 'not available')}>
      {v ?? '—'}
    </span>
  );
}

export const GripIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
);

export const BookmarkBadge = () => (
  <span className="badge-next" role="img" aria-label="Up next">
    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1z" /></svg>
  </span>
);

/** What the AI found in a book (Content check): the sex-scenes level, other warnings, a summary. Kept on the book. */
export interface BookContent { sex: 'none' | 'mild' | 'explicit' | 'unknown'; sex_note: string; warnings: string[]; note: string; sure: 'high' | 'medium' | 'low'; at: string }
export const bookContentOf = (t: { data?: unknown } | null | undefined): BookContent | null => ((t?.data ?? null) as { content_ai?: BookContent } | null)?.content_ai ?? null;
/** The mark in lists: 18+ (explicit sex scenes) or 16+ (sex, not described). Only with the Content check setting on. */
export function SexPill({ t, on }: { t: { data?: unknown } | null | undefined; on: boolean }) {
  const c = on ? bookContentOf(t) : null;
  if (!c || (c.sex !== 'explicit' && c.sex !== 'mild')) return null;
  return <> <span className={'sex-pill ' + c.sex} title={c.sex_note || (c.sex === 'explicit' ? 'Explicit sex scenes' : 'Sex scenes, not described in detail')}>{c.sex === 'explicit' ? '18+' : '16+'}</span></>;
}
