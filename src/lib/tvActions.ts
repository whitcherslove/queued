import type { ItemLog, LibItem, Mark, SeasonEps, Title } from './types';
import { addShowLog, deleteLog, setMarks, updateItem } from './remote';
import { coveredSeasons, isEnded, logScope, planOf, progress, seasonsOf, todayIso } from './tv';

/**
 * Mark or unmark episodes, then move the show between Backlog / Watching / Watched
 * and write (or withdraw) the journal entry. Returns the new marks and whether the plan was just finished.
 */
export async function applyEpisodeMarks(item: LibItem, t: Title, eps: SeasonEps[], marks: Mark[], logs: ItemLog[], list: { season: number; episode: number }[], on: boolean): Promise<{ marks: Mark[]; finished: boolean }> {
  const now = new Date().toISOString();
  const keep = marks.filter((m) => !(m.library_id === item.id && list.some((x) => x.season === m.season && x.episode === m.episode)));
  const next = on ? keep.concat(list.map((x) => ({ library_id: item.id, season: x.season, episode: x.episode, watched_at: now }))) : keep;
  await setMarks(item.id, list, on);

  // Ticking an episode of a season you haven't logged yet (a new season, the rest of an ended show) starts watching it
  if (on && item.status === 'done') {
    const covered = coveredSeasons(t, logs);
    const fresh = [...new Set(list.map((x) => x.season))].filter((n) => !covered.has(n));
    if (fresh.length) {
      const rest = seasonsOf(t).map((x) => x.n).filter((n) => !covered.has(n) && n >= Math.min(...fresh));
      await updateItem(item.id, { status: 'playing', plan_seasons: rest, plan_from: rest[0], plan_to: rest[rest.length - 1], run_started_at: new Date(Date.now() - 1000).toISOString(), started_on: todayIso(), up_next: false });
      return { marks: next, finished: false };
    }
  }
  const mine = next.filter((m) => m.library_id === item.id);
  const p = progress(item, t, eps, mine);
  const isDone = item.status === 'done' || item.status === 'dropped';
  const since = item.run_started_at ?? '';  // the entry written in this run, if any
  const runLog = logs.find((l) => since && l.watched_at >= since) ?? null;
  if (p.complete && !isDone) {
    // the entry covers what you actually finished: the plan's seasons that are out (a season not out yet stays "for later")
    // the rating that goes with it: the whole show → your overall rating (in a rewatch — the rewatch's own);
    // a season or a few → no rating here (each season keeps its own season rating)
    const ov = ((item.overrides as Record<string, unknown> | null) ?? {}) as { run_tier?: string | null; run_score?: number | null };
    // "Full series" only for a show that has ended; a running one records the seasons you finished (more will come)
    // …and not over seasons already in the journal (outside a rewatch): those would read as a second viewing
    const covered = item.rewatch ? new Set<number>() : coveredSeasons(t, logs.filter((l) => !l.dropped));
    const newOnes = p.doneSeasons.filter((n) => !covered.has(n));
    const whole = planOf(item) === null && isEnded(t) && covered.size === 0;
    const scope = whole ? null : newOnes.length ? newOnes : p.doneSeasons;
    // a rewatch: its overall rating (My take while rewatching) is the rating of this viewing, whatever it covered;
    // a first watch: the whole show → your overall rating; a season or a few → none here (each season keeps its own)
    const carries = item.rewatch || whole;
    const tier = carries ? (item.rewatch ? ov.run_tier ?? null : (item as LibItem & { tier?: string | null }).tier ?? null) : null;
    const score = carries ? (item.rewatch ? ov.run_score ?? null : item.score ?? null) : null;
    // written once on the server: a double tap, Home + card or two phones can't make a second entry.
    // An entry for one season with no rating given takes that season's rating of this viewing (rated before it was finished).
    await addShowLog(item.id, { ...logScope(scope), watched_at: p.lastSeen ?? now, tier, score, rewatch: !!item.rewatch } as Partial<ItemLog>);
    // a finished rewatch's rating becomes the show's latest; the stand-in goes away
    const rest = { ...((item.overrides as Record<string, unknown>) ?? {}) }; const hadRun = 'run_tier' in rest || 'run_score' in rest; delete rest.run_tier; delete rest.run_score;
    await updateItem(item.id, { status: 'done', up_next: false, rewatch: false, ...(item.rewatch && (ov.run_tier || ov.run_score != null) ? { tier: ov.run_tier ?? null, score: ov.run_score ?? null } : {}), ...(hadRun ? { overrides: rest } : {}) } as never);
    return { marks: next, finished: true };
  }
  if (!p.complete && isDone && runLog && !runLog.tier) {
    await deleteLog(runLog.id);
    await updateItem(item.id, { status: p.anySeen ? 'playing' : 'backlog' });
  } else if (item.status === 'backlog' && p.anySeen) await updateItem(item.id, { status: 'playing', up_next: false, started_on: todayIso() });
  else if (item.status === 'playing' && !p.anySeen) await updateItem(item.id, { status: 'backlog' });
  return { marks: next, finished: false };
}

// ---------- state changes, named after where the show ends up ----------
const planPatch = (seasons: number[] | null) => ({ plan_seasons: seasons && seasons.length ? seasons : null, plan_from: seasons && seasons.length ? seasons[0] : null, plan_to: seasons && seasons.length ? seasons[seasons.length - 1] : null });

/** → Watching: start these seasons now. */
export function startWatching(item: LibItem, seasons: number[] | null) {
  return updateItem(item.id, { status: 'playing', ...planPatch(seasons), run_started_at: new Date().toISOString(), started_on: todayIso(), up_next: false });
}
/** → Backlog: watch these seasons later. */
export function moveToBacklog(item: LibItem, seasons: number[] | null, position: number) {
  return updateItem(item.id, { status: 'backlog', ...planPatch(seasons), run_started_at: new Date().toISOString(), position, up_next: false });
}
/** → Dropped: gone from every list (search still finds it); journal entries stay. */
export function dropShow(item: LibItem) {
  return updateItem(item.id, { status: 'dropped', up_next: false });
}
/** Dropped → back: to Watched-based states if you've logged it, otherwise to Backlog. */
export function bringBack(item: LibItem, hasLogs: boolean, position: number) {
  return hasLogs ? updateItem(item.id, { status: 'done', ...planPatch(null) }) : updateItem(item.id, { status: 'backlog', position });
}
