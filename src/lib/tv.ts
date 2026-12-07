import type { LibItem, Mark, SeasonEps, Title, TvSeason } from './types';

const localDayOf = (iso: string) => { if (iso.length <= 10) return iso; const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

export function seasonsOf(t: Title): TvSeason[] {
  return (((t.data as any)?.seasons ?? []) as TvSeason[]).filter((s) => s.n > 0).sort((a, b) => a.n - b.n);
}

export function isEnded(t: Title): boolean {
  return ['Ended', 'Canceled'].includes((t.data as any)?.status);
}

type PlanLike = Pick<LibItem, 'plan_from' | 'plan_to' | 'plan_seasons'>;
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

/** The planned seasons as a list, or null for the full series. */
export function planOf(item: PlanLike): number[] | null {
  if (item.plan_seasons && item.plan_seasons.length) return [...item.plan_seasons].sort((a, b) => a - b);
  if (item.plan_from != null) return range(item.plan_from, item.plan_to ?? item.plan_from);
  return null;
}

/** Seasons a journal entry covers, or null for the full series. */
export function logSeasons(l: { scope?: string; season_from?: number | null; season_to?: number | null; seasons?: number[] | null }): number[] | null {
  if (l.scope === 'show') return null;
  if (l.seasons && l.seasons.length) return [...l.seasons].sort((a, b) => a - b);
  if (l.season_from != null) return range(l.season_from, l.season_to ?? l.season_from);
  return null;
}

/** Seasons covered by the plan: full series = every season. */
export function scopeSeasons(item: PlanLike, t: Title): number[] {
  const all = seasonsOf(t).map((s) => s.n), plan = planOf(item);
  return plan ? all.filter((n) => plan.includes(n)) : all;
}

/** "Season 3", "Seasons 1–3", "Seasons 1, 3", "Full series" */
export function seasonsName(list: number[] | null): string {
  if (!list || !list.length) return 'Full series';
  if (list.length === 1) return 'Season ' + list[0];
  const contiguous = list.every((n, i) => i === 0 || n === list[i - 1] + 1);
  return contiguous ? 'Seasons ' + list[0] + '–' + list[list.length - 1] : 'Seasons ' + list.join(', ');
}

const yr = (d: string | null | undefined) => (d ? d.slice(0, 4) : '');

export function showYears(t: Title): string {
  const first = yr(t.release_date) || (t.year ? String(t.year) : '');
  const last = yr((t.data as any)?.last_air_date);
  if (!isEnded(t)) return first ? first + '–' : '';
  return first && last && last !== first ? first + '–' + last : first;
}

/** "Full series · 1999–2007", "Season 3 · 2026", "Seasons 1–3 · 2023–2025", "Seasons 1, 3 · 2023–2026" */
export function scopeLabel(list: number[] | null, t: Title): string {
  if (!list || !list.length) return 'Full series' + (showYears(t) ? ' · ' + showYears(t) : '');
  const ss = seasonsOf(t), sorted = [...list].sort((x, y) => x - y);
  const a = yr(ss.find((s) => s.n === sorted[0])?.air_date), b = yr(ss.find((s) => s.n === sorted[sorted.length - 1])?.air_date);
  const years = a && b && a !== b ? a + '–' + b : a || b;
  return seasonsName(sorted) + (years ? ' · ' + years : '');
}

export function logScope(list: number[] | null) {
  if (!list || !list.length) return { scope: 'show' as const, season_from: null, season_to: null, seasons: null };
  const s = [...list].sort((a, b) => a - b);
  return { scope: (s.length === 1 ? 'season' : 'seasons') as 'season' | 'seasons', season_from: s[0], season_to: s[s.length - 1], seasons: s };
}

/** The specials (TMDB season 0 episode numbers) someone picked for their viewing. */
export const specialsOf = (item: { overrides?: unknown }): number[] => (((item.overrides as { specials?: number[] } | null)?.specials) ?? []);

/**
 * Seasons without season 0, with the picked specials placed inside the season they aired after
 * (right after the last episode that aired before them). Each placed special keeps s = 0 so marks stay "0:n".
 */
export function mergeSpecials(eps: SeasonEps[], picked: number[]): SeasonEps[] {
  const main = eps.filter((e) => e.season !== 0).map((e) => ({ ...e, episodes: [...e.episodes] })).sort((a, b) => a.season - b.season);
  const sp = eps.find((e) => e.season === 0);
  if (!sp || !picked.length || !main.length) return main;
  sp.episodes.filter((x) => picked.includes(x.n)).sort((a, b) => (a.air_date ?? '9999').localeCompare(b.air_date ?? '9999')).forEach((x) => {
    const at = x.air_date ?? '9999';
    // the season: the last one that started on or before the special
    let target = main[0];
    main.forEach((se) => { const first = se.episodes.find((e) => e.air_date)?.air_date ?? se.air_date; if (first && first <= at) target = se; });
    let pos = target.episodes.length;
    for (let i = target.episodes.length - 1; i >= 0; i--) { const d = target.episodes[i].air_date; if (!d || d > at) pos = i; else break; }
    target.episodes.splice(pos, 0, { ...x, s: 0 });
  });
  return main;
}

export interface EpRef { season: number; episode: number; name: string; air_date: string | null; runtime?: number | null }
export interface Progress {
  aired: number; seen: number; total: number; pct: number;
  nextEp: EpRef | null; nextFuture: EpRef | null; lastSeen: string | null;
  complete: boolean; caughtUp: boolean; anySeen: boolean;
  /** minutes of the aired episodes still to watch (each episode's own length; unknown ones → the show's usual length) */
  leftMin: number;
  /** started seasons fully out and watched */ doneSeasons: number[];
  /** all that's out is watched, and the next episode is more than two weeks away (or has no date) */ onBreak: boolean;
}

/** Progress over the planned seasons. During a rewatch, marks older than the rewatch start do not count. */
/** a date N days from "today" (YYYY-MM-DD) */
const plusDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** how soon the next episode has to be for a caught-up show to stay in Watching (otherwise it's "Up to date for now") */
export const SOON_DAYS = 14;

/**
 * Where you are in your plan.
 * - Seasons that have started airing count with ALL their episodes (aired or not): 3 of 8 → 37%, not 100%.
 * - Seasons that haven't started yet (nothing aired) are "for later": they don't count, and don't keep the show open —
 *   unless their first episode is coming within two weeks.
 */
export function progress(item: Pick<LibItem, 'plan_from' | 'plan_to' | 'plan_seasons' | 'run_started_at'> & { rewatch?: boolean; overrides?: unknown }, t: Title, eps0: SeasonEps[], marks: Mark[], today = todayIso()): Progress {
  const scope = scopeSeasons(item, t);
  const eps = mergeSpecials(eps0, specialsOf(item));   // season 0 counts only for the specials you picked
  // Only a rewatch starts from scratch; otherwise every mark counts, whenever it was made.
  const since = item.rewatch ? item.run_started_at ?? '' : '';
  const seenSet = new Set(marks.filter((m) => m.watched_at >= since).map((m) => m.season + ':' + m.episode));
  let aired = 0, seen = 0, total = 0, nextEp: EpRef | null = null, nextFuture: EpRef | null = null, lastSeen: string | null = null;
  const known = new Set(eps.map((e) => e.season));
  const started: number[] = [], done: number[] = [];
  const runs: number[] = [], leftRuns: (number | null)[] = [];
  let laterFirst: EpRef | null = null;   // the first episode of a season that hasn't started yet
  scope.forEach((sn) => {
    const list = eps.find((e) => e.season === sn)?.episodes ?? [];
    const isStarted = list.some((e) => !!e.air_date && e.air_date <= today);
    if (!isStarted) {
      const first = list.filter((e) => !!e.air_date).sort((a, b) => a.air_date!.localeCompare(b.air_date!))[0] ?? list[0];
      if (first && !laterFirst) laterFirst = { season: first.s ?? sn, episode: first.n, name: first.name, air_date: first.air_date, runtime: first.runtime ?? null };
      return;
    }
    started.push(sn);
    let allOut = true, allSeen = true;
    list.forEach((e) => {
      total++;
      const es = e.s ?? sn;   // a special placed in this season keeps its own season 0
      const ref = { season: es, episode: e.n, name: e.name, air_date: e.air_date, runtime: e.runtime ?? null };
      if (e.runtime) runs.push(e.runtime);
      if (!!e.air_date && e.air_date <= today) {
        aired++;
        if (seenSet.has(es + ':' + e.n)) seen++;
        else { allSeen = false; if (!nextEp) nextEp = ref; leftRuns.push(e.runtime ?? null); }
      } else { allOut = false; if (!nextFuture) nextFuture = ref; }
    });
    if (allOut && allSeen) done.push(sn);
  });
  if (!nextFuture) nextFuture = laterFirst;
  marks.forEach((m) => { if (m.watched_at >= since && (scope.includes(m.season) || m.season === 0) && (!lastSeen || m.watched_at > lastSeen)) lastSeen = m.watched_at; });
  const allKnown = scope.length > 0 && scope.every((n) => known.has(n));
  const planEndsInPast = planOf(item) !== null || isEnded(t);
  const nf = nextFuture as EpRef | null;
  const soon = !!nf && !!nf.air_date && nf.air_date <= plusDays(today, SOON_DAYS);
  // done "for now": every started season is fully out and watched, and nothing in the plan airs within two weeks
  const complete = allKnown && started.length > 0 && done.length === started.length && planEndsInPast && !soon;
  // an episode without a length counts as the show's usual one: the middle of the known lengths, else TMDB's, else 45 min
  const usual = runs.length ? [...runs].sort((a, b) => a - b)[Math.floor(runs.length / 2)] : (t.runtime || 45);
  const leftMin = leftRuns.reduce<number>((a, r) => a + (r ?? usual), 0);
  return { leftMin, aired, seen, total, pct: total ? Math.round((seen / total) * 100) : 0, nextEp, nextFuture, lastSeen, complete,
    caughtUp: aired > 0 && seen === aired && !complete, anySeen: seen > 0, doneSeasons: done, onBreak: !nextEp && !complete && !soon };
}

export function epLabel(e: { season: number; episode: number }): string {
  if (e.season === 0) return 'Special';
  return 'S' + e.season + ' · E' + e.episode;
}

type LogLike = { scope?: string; season_from?: number | null; season_to?: number | null; seasons?: number[] | null; watched_at: string; tier?: string | null };

/**
 * Seasons covered by your journal. A "Full series" entry of an ended show covers every season;
 * of a running show — every season that had aired by then.
 */
export function coveredSeasons(t: Title, logs: LogLike[]): Set<number> {
  const ss = seasonsOf(t), out = new Set<number>();
  logs.forEach((l) => {
    const list = logSeasons(l);
    if (list) list.forEach((n) => out.add(n));
    else ss.forEach((s) => { if (isEnded(t) || (s.air_date && s.air_date <= localDayOf(l.watched_at))) out.add(s.n); });
  });
  return out;
}

/** Highest season covered by your journal. */
export function maxLoggedSeason(t: Title, logs: LogLike[]): number {
  return Math.max(0, ...coveredSeasons(t, logs));
}

/** Seasons that appeared after the ones you've logged (announced or already out). */
export function newSeasons(t: Title, logs: LogLike[]): number[] {
  if (!logs.length) return [];
  const max = maxLoggedSeason(t, logs);
  return seasonsOf(t).filter((s) => s.n > max).map((s) => s.n);
}

export function seasonAir(t: Title, n: number): string | null {
  return seasonsOf(t).find((s) => s.n === n)?.air_date ?? null;
}

type FollowLog = LogLike & { tier?: string | null };
const localDayOfIso = (iso: string) => { if (iso.length <= 10) return iso; const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

/**
 * Seasons a followed show waits for in Caught up (empty list = "up to date, no new season yet"), or null if it isn't followed.
 * Followed = has journal entries, not stopped/dropped/being rewatched; ended shows only for a season that premiered after your last entry.
 */
export type ShowState = 'progress' | 'newSeason' | 'lastChance' | 'caughtUp' | 'upToDate' | 'backlog' | 'upNext' | 'dropped' | 'finished';

/**
 * Where a show lives — one state per show:
 *  progress   — you're watching and there's an aired episode to watch (Watching › In progress)
 *  caughtUp   — waiting: the next episode/season is coming or announced (Watching › Caught up)
 *  upToDate   — running, everything seen, nothing announced yet (Watching › Caught up › Up to date)
 *  newSeason  — running show, a season you haven't started is out (Watching › New season out)
 *  lastChance — ended/canceled, there are seasons you haven't watched (Watching › Last chance)
 *  backlog    — you plan to watch it later (Backlog)
 *  dropped    — you dropped it; only search finds it
 *  finished   — ended and fully watched (only in Watched)
 */
export function showState(item: Pick<LibItem, 'status' | 'plan_from' | 'plan_to' | 'plan_seasons' | 'run_started_at'> & { rewatch?: boolean }, t: Title, logs: FollowLog[], p?: Progress | null, today = todayIso()): { state: ShowState; seasons: number[] } {
  if (item.status === 'dropped') return { state: 'dropped', seasons: [] };
  if (item.status === 'backlog') return { state: 'backlog', seasons: planOf(item) ?? [] };
  if (item.status === 'playing') {
    if (p?.nextEp) return { state: 'progress', seasons: planOf(item) ?? [] };
    return { state: 'caughtUp', seasons: planOf(item) ?? [] };
  }
  const covered = coveredSeasons(t, logs);
  const unseen = seasonsOf(t).filter((s) => !covered.has(s.n));
  const out = unseen.filter((s) => !!s.air_date && s.air_date <= today).map((s) => s.n);
  if (isEnded(t)) return out.length ? { state: 'lastChance', seasons: out } : { state: 'finished', seasons: [] };
  if (!logs.length) return { state: 'finished', seasons: [] };
  if (out.length) return { state: 'newSeason', seasons: out };
  const coming = unseen.map((s) => s.n);
  return coming.length ? { state: 'caughtUp', seasons: coming } : { state: 'upToDate', seasons: [] };
}

export const STATE_LABEL: Record<ShowState, string> = {
  progress: 'In progress', newSeason: 'New season out', lastChance: 'Last chance', caughtUp: 'Caught up',
  upToDate: 'Up to date', backlog: 'Backlog', upNext: 'Up next', dropped: 'Dropped', finished: 'Finished'
};

/** "52m", "1h 5m" */
export function epRuntime(min: number | null | undefined): string {
  if (!min) return '';
  return min >= 60 ? Math.floor(min / 60) + 'h ' + (min % 60 ? (min % 60) + 'm' : '').trim() : min + 'm';
}

/** What to show as the state label: a Backlog show pinned as Up next reads "Up next" (same as movies). */
export function shownState(state: ShowState, upNext: boolean): ShowState {
  return state === 'backlog' && upNext ? 'upNext' : state;
}
