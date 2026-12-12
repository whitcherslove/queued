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

/** How a game runs on Steam Deck (AI, with Valve's status and ProtonDB): kept on the game per Deck model. */
export interface DeckSet { game: { name: string; value: string }[]; deck: { name: string; value: string }[]; battery: string }
export interface DeckInfo { rates?: string[]; fps: Record<string, 'yes' | 'no' | 'maybe'>; best: number; sets?: Partial<Record<string, DeckSet>>;   // rates: 60/40/30, or 90/60/45/30 for OLED
  game?: DeckSet['game']; deck?: DeckSet['deck']; battery?: string;   // older answers: one set, for the best pick
  note: string; sure: 'high' | 'medium' | 'low'; verified: string | null; proton: string | null; model: 'any' | 'lcd' | 'oled'; at: string }
export const deckOf = (t: { data?: unknown } | null | undefined, model: 'any' | 'lcd' | 'oled' = 'any'): DeckInfo | null =>
  ((t?.data ?? null) as { deck_ai?: Partial<Record<string, DeckInfo>> } | null)?.deck_ai?.[model] ?? null;
/** The settings for one frame rate (older answers only have the best pick's). */
export const deckSet = (d: DeckInfo, f: string): DeckSet | null =>
  d.sets?.[f] ?? (String(d.best) === f && (d.game || d.deck) ? { game: d.game ?? [], deck: d.deck ?? [], battery: d.battery ?? '' } : null);
/** The frame rates an answer covers (older answers: 60 / 40 / 30). */
export const deckRates = (d: DeckInfo): string[] => (d.rates?.length ? d.rates : ['60', '40', '30']);
