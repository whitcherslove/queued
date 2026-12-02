import type { ItemLog } from './types';

/** The first viewing's key; a rewatch is keyed by its start. */
export const FIRST_KEY = '1970-01-01T00:00:00+00:00';
const ms = (k: string | null | undefined) => new Date(k ?? FIRST_KEY).getTime();
export const sameKey = (a: string | null | undefined, b: string | null | undefined) => ms(a) === ms(b);

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st */
export function ordinal(n: number): string {
  const t = n % 100;
  return n + (t >= 11 && t <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th');
}
/** "2023", or "2025–26" when a viewing spans years */
export function years(dates: string[]): string {
  const ys = dates.map((d) => d.slice(0, 4)).sort();
  if (!ys.length) return '';
  return ys[0] === ys[ys.length - 1] ? ys[0] : ys[0] + '–' + ys[ys.length - 1].slice(2);
}

export interface ShowRun { key: string; logs: ItemLog[]; current: boolean; label: string }

/**
 * A show's viewings, oldest first: its journal entries grouped by the viewing they belong to,
 * plus the rewatch going on now (even before it has any entry). Labels: "1st watch · 2023", "Rewatch · 2025", "Rewatch 2 · Now".
 */
export function showRuns(logs: ItemLog[], now: { rewatching: boolean; since: string | null; playing: boolean; ongoing?: boolean }): ShowRun[] {
  const byKey = new Map<number, { key: string; logs: ItemLog[] }>();
  for (const l of logs) {
    const k = l.run_key ?? FIRST_KEY, m = ms(k);
    if (!byKey.has(m)) byKey.set(m, { key: k, logs: [] });
    byKey.get(m)!.logs.push(l);
  }
  const curMs = now.rewatching && now.since ? ms(now.since) : null;
  if (curMs != null && !byKey.has(curMs)) byKey.set(curMs, { key: now.since!, logs: [] });
  // in the order they happened: by each viewing's first entry (the one going on now is always last) —
  // not by its key, so an old entry flagged "rewatch" by mistake can't jump ahead of the real first watch
  const runs = [...byKey.entries()].map(([m, r]) => ({
    key: r.key, current: m === curMs,
    logs: r.logs.sort((a, b) => a.watched_at.localeCompare(b.watched_at))
  })).sort((a, b) => (a.current ? 1 : 0) - (b.current ? 1 : 0) || (a.logs[0]?.watched_at ?? '').localeCompare(b.logs[0]?.watched_at ?? ''));
  const thisYear = String(new Date().getFullYear());
  return runs.map((r, i) => {
    // a viewing still open — the rewatch going on, or the latest one of a show still airing (its next season continues it):
    // "2024–Now"; started this year → "Now"
    const open = r.current || (!!now.ongoing && i === runs.length - 1 && !now.rewatching);
    const start = (r.logs[0]?.watched_at ?? r.key).slice(0, 4);
    const when = r.current && !r.logs.length ? (now.playing ? 'Now' : 'Planned')
      : open ? (start === thisYear ? 'Now' : start + '–Now') : years(r.logs.map((l) => l.watched_at));
    return { ...r, label: ordinal(i + 1) + ' watch · ' + when };
  });
}

/** Is this mark part of that viewing? (marks are dated: a viewing runs from its start to the next one's) */
export function inRun(watchedAt: string, runs: ShowRun[], i: number): boolean {
  // a viewing starts at its key (a rewatch's start); one without (the "first viewing" key) — right after the one before it ended
  const start = (j: number) => (j === 0 ? -Infinity : ms(runs[j].key) > ms(FIRST_KEY) ? ms(runs[j].key)
    : (runs[j - 1].logs.length ? new Date(runs[j - 1].logs[runs[j - 1].logs.length - 1].watched_at).getTime() + 1 : ms(runs[j].key)));
  const from = start(i), to = i + 1 < runs.length ? start(i + 1) : Infinity;
  const t = new Date(watchedAt).getTime();
  return t >= from && t < to;
}
