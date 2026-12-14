import type { MsShow } from './admin';
import type { TvImportRow } from './importer';

/** What the admin decided for an unclear show: a TMDB id, or null to leave it out. */
export type MsChoices = Record<number, string | null>;

export const MS_STATUS: Record<MsShow['status'], string> = { finished: 'finished', watching: 'watching', cancelled: 'dropped', later: 'plan to watch' };

/** The TMDB id a show goes in with (found, or picked by hand), or null if it stays out. */
export function msSourceId(s: MsShow, choices: MsChoices): string | null {
  if (s.id in choices) return choices[s.id];
  return s.match?.sourceId ?? null;
}

/** Shows that still need a decision: no match and nothing picked yet. */
export const msOpen = (shows: MsShow[], choices: MsChoices) => shows.filter((s) => !s.match && !(s.id in choices) && s.candidates.length > 0);

/** Rows stored for the friend's email; the server imports each one as it is (no matching again). */
export function msRows(shows: MsShow[], choices: MsChoices, email: string): TvImportRow[] {
  const out: TvImportRow[] = [];
  shows.forEach((s, i) => {
    const sourceId = msSourceId(s, choices);
    if (!sourceId) return;
    out.push({
      email: email.trim().toLowerCase(), title: s.original || s.title, year: s.year, rating: null, score: s.rating >= 1 ? s.rating : null,
      finishAt: null, rewatch: false, seasons: [], metascore: null, imdb: null, ask: null, answer: null, order: i,
      myshows: { id: s.id, sourceId, status: s.status, rating: s.rating, watched: s.watched, total: s.total }
    });
  });
  return out;
}

export function msCounts(shows: MsShow[]) {
  const by = { finished: 0, watching: 0, cancelled: 0, later: 0 } as Record<MsShow['status'], number>;
  shows.forEach((s) => { if (s.status in by) by[s.status]++; });
  return { by, rated: shows.filter((s) => s.rating > 0).length, found: shows.filter((s) => s.match).length,
    unclear: shows.filter((s) => !s.match && s.candidates.length > 0).length, missing: shows.filter((s) => !s.match && !s.candidates.length).length };
}
