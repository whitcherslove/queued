import type { ItemLog } from './types';

/** The first viewing's key; a rewatch is keyed by its start. */
export const FIRST_KEY = '1970-01-01T00:00:00+00:00';
const ms = (k: string | null | undefined) => new Date(k ?? FIRST_KEY).getTime();
export const sameKey = (a: string | null | undefined, b: string | null | undefined) => ms(a) === ms(b);

export interface ShowRun { key: string; logs: ItemLog[]; current: boolean; label: string }

/**
 * A show's viewings, oldest first: its journal entries grouped by the viewing they belong to,
 * plus the rewatch going on now (even before it has any entry). Labels: "1st watch · 2023", "Rewatch · 2025", "Rewatch 2 · Now".
 */
export function showRuns(logs: ItemLog[], now: { rewatching: boolean; since: string | null; playing: boolean }): ShowRun[] {
  const byKey = new Map<number, { key: string; logs: ItemLog[] }>();
  for (const l of logs) {
    const k = l.run_key ?? FIRST_KEY, m = ms(k);
    if (!byKey.has(m)) byKey.set(m, { key: k, logs: [] });
    byKey.get(m)!.logs.push(l);
  }
  const curMs = now.rewatching && now.since ? ms(now.since) : null;
  if (curMs != null && !byKey.has(curMs)) byKey.set(curMs, { key: now.since!, logs: [] });
  const runs = [...byKey.entries()].sort((a, b) => a[0] - b[0]).map(([m, r]) => ({
    key: r.key, current: m === curMs,
    logs: r.logs.sort((a, b) => a.watched_at.localeCompare(b.watched_at))
  }));
  return runs.map((r, i) => {
    const name = i === 0 ? '1st watch' : 'Rewatch' + (i > 1 ? ' ' + i : '');
    const when = r.current ? (now.playing ? 'Now' : 'Planned') : (r.logs[r.logs.length - 1]?.watched_at ?? r.key).slice(0, 4);
    return { ...r, label: name + ' · ' + when };
  });
}

/** Is this mark part of that viewing? (marks are dated: a viewing runs from its start to the next one's) */
export function inRun(watchedAt: string, runs: ShowRun[], i: number): boolean {
  const from = i === 0 ? -Infinity : ms(runs[i].key), to = i + 1 < runs.length ? ms(runs[i + 1].key) : Infinity;
  const t = new Date(watchedAt).getTime();
  return t >= from && t < to;
}
