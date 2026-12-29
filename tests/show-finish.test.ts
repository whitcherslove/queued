import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { fn: string; args: unknown[] }[] = [];
vi.mock('../src/lib/remote', () => ({
  addShowLog: vi.fn(async (...a: unknown[]) => { calls.push({ fn: 'addShowLog', args: a }); return { id: 'new' }; }),
  deleteLog: vi.fn(async (...a: unknown[]) => { calls.push({ fn: 'deleteLog', args: a }); }),
  setMarks: vi.fn(async (...a: unknown[]) => { calls.push({ fn: 'setMarks', args: a }); }),
  updateItem: vi.fn(async (...a: unknown[]) => { calls.push({ fn: 'updateItem', args: a }); })
}));
import { applyEpisodeMarks } from '../src/lib/tvActions';
import type { LibItem, Title, SeasonEps, Mark, ItemLog } from '../src/lib/types';

const title = (status: string): Title => ({ id: 't', kind: 'tv', source: 'tmdb', source_id: '1', imdb_id: null, title: 'Rings', release_date: '2022-09-01', year: 2022, runtime: 60,
  directors: [], genres: [], overview: null, poster_url: null, backdrop_url: null, metascore: null, imdb_rating: null,
  data: { status, seasons: [1, 2, 3].map((n) => ({ n, name: 'S' + n, air_date: ['2022-09-01', '2024-08-01', '2026-11-01'][n - 1], episode_count: 2 })) } } as Title);
const eps: SeasonEps[] = [1, 2, 3].map((n) => ({ title_id: 't', season: n, name: 'S' + n, air_date: null, episodes: [1, 2].map((e) => ({ n: e, name: '', air_date: ['2022-09-0', '2024-08-0', '2026-11-0'][n - 1] + e, runtime: 60 })) } as unknown as SeasonEps));
const item = (o: Partial<LibItem> = {}): LibItem => ({ id: 'L', title_id: 't', section: 'tv', status: 'playing', plan_seasons: [3], plan_from: 3, plan_to: 3, run_started_at: '2026-12-06T00:00:00Z', rewatch: false, overrides: {}, ...o } as unknown as LibItem);
const seen = (s: number, e: number): Mark => ({ library_id: 'L', season: s, episode: e, watched_at: '2026-12-09T19:00:00Z' } as Mark);
const oldLogs = [{ id: 'a', scope: 'season', season_from: 1, season_to: 1, seasons: [1], watched_at: '2023-06-19' }, { id: 'b', scope: 'season', season_from: 2, season_to: 2, seasons: [2], watched_at: '2024-08-08' }] as unknown as ItemLog[];

describe('finishing a season of a running show', () => {
  beforeEach(() => { calls.length = 0; });

  it('the last episode of season 3 writes ONE entry for season 3 only, through the once-only server call', async () => {
    const all = [...[1, 2].flatMap((s) => [seen(s, 1), seen(s, 2)]), seen(3, 1)];
    const r = await applyEpisodeMarks(item(), title('Returning Series'), eps, all, oldLogs, [{ season: 3, episode: 2 }], true);
    expect(r.finished).toBe(true);
    const adds = calls.filter((c) => c.fn === 'addShowLog');
    expect(adds).toHaveLength(1);
    expect(adds[0].args[1]).toMatchObject({ scope: 'season', season_from: 3, season_to: 3, seasons: [3], tier: null, score: null });
  });

  it('a running show watched to the end of what has aired (no plan) is "caught up": no entry yet', async () => {
    const all = [1, 2, 3].flatMap((s) => [seen(s, 1), seen(s, 2)]).slice(0, 5);
    const r = await applyEpisodeMarks(item({ plan_seasons: null, plan_from: null, plan_to: null } as Partial<LibItem>), title('Returning Series'), eps, all, oldLogs, [{ season: 3, episode: 2 }], true);
    expect(r.finished).toBe(false);
    expect(calls.filter((c) => c.fn === 'addShowLog')).toHaveLength(0);
  });

  it('an ended show finished after earlier seasons were logged: only the new season, no fake second viewing', async () => {
    const all = [1, 2, 3].flatMap((s) => [seen(s, 1), seen(s, 2)]).slice(0, 5);
    await applyEpisodeMarks(item({ plan_seasons: null, plan_from: null, plan_to: null, tier: 'awesome', score: 4 } as Partial<LibItem>), title('Ended'), eps, all, oldLogs, [{ season: 3, episode: 2 }], true);
    const adds = calls.filter((c) => c.fn === 'addShowLog');
    expect(adds).toHaveLength(1);
    expect(adds[0].args[1]).toMatchObject({ scope: 'season', seasons: [3], tier: null });   // 1 and 2 are already in the journal → only 3, not "Full series" (no fake second viewing)
  });

  it('an ended show watched in full with nothing logged before: one "Full series" entry with the overall rating', async () => {
    const all = [1, 2, 3].flatMap((s) => [seen(s, 1), seen(s, 2)]).slice(0, 5);
    await applyEpisodeMarks(item({ plan_seasons: null, plan_from: null, plan_to: null, tier: 'awesome', score: 4 } as Partial<LibItem>), title('Ended'), eps, all, [], [{ season: 3, episode: 2 }], true);
    expect(calls.find((c) => c.fn === 'addShowLog')!.args[1]).toMatchObject({ scope: 'show', tier: 'awesome', score: 4 });
  });

  it('marking an episode that does not finish the season writes nothing', async () => {
    await applyEpisodeMarks(item(), title('Returning Series'), eps, [], oldLogs, [{ season: 3, episode: 1 }], true);
    expect(calls.filter((c) => c.fn === 'addShowLog')).toHaveLength(0);
  });

  // ---------- rewatch: My take of the rewatch is the rating of this viewing ----------
  const rewatchMarks = [1, 2, 3].flatMap((s) => [seen(s, 1), seen(s, 2)]).slice(0, 5);
  const ov = { run_tier: 'ten', run_score: 5, poster_url: 'x' };

  it('a rewatch of a running show (seasons 1–3) carries its My take into the entry and becomes the show’s My take', async () => {
    const it = item({ rewatch: true, plan_seasons: [1, 2, 3], plan_from: 1, plan_to: 3, run_started_at: '2026-12-01T00:00:00Z', tier: 'fine', score: 3, overrides: ov } as Partial<LibItem>);
    const r = await applyEpisodeMarks(it, title('Returning Series'), eps, rewatchMarks, oldLogs, [{ season: 3, episode: 2 }], true);
    expect(r.finished).toBe(true);
    const add = calls.find((c) => c.fn === 'addShowLog')!.args[1];
    expect(add).toMatchObject({ scope: 'seasons', seasons: [1, 2, 3], tier: 'ten', score: 5, rewatch: true });
    const up = calls.find((c) => c.fn === 'updateItem')!.args[1] as Record<string, unknown>;
    expect(up).toMatchObject({ status: 'done', rewatch: false, tier: 'ten', score: 5 });
    expect(up.overrides).toEqual({ poster_url: 'x' });   // the stand-in is gone, the rest of overrides stays
  });

  it('a one-season rewatch also carries the rewatch rating (the server keeps the season’s own one if it has it)', async () => {
    const it = item({ rewatch: true, plan_seasons: [3], plan_from: 3, plan_to: 3, run_started_at: '2026-12-01T00:00:00Z', overrides: ov } as Partial<LibItem>);
    await applyEpisodeMarks(it, title('Returning Series'), eps, [seen(3, 1)], oldLogs, [{ season: 3, episode: 2 }], true);
    expect(calls.find((c) => c.fn === 'addShowLog')!.args[1]).toMatchObject({ seasons: [3], tier: 'ten', score: 5, rewatch: true });
  });

  it('a rewatch with no My take yet: the entry is unrated and the show keeps its earlier My take', async () => {
    const it = item({ rewatch: true, plan_seasons: [1, 2, 3], plan_from: 1, plan_to: 3, run_started_at: '2026-12-01T00:00:00Z', tier: 'fine', score: 3, overrides: {} } as Partial<LibItem>);
    await applyEpisodeMarks(it, title('Returning Series'), eps, rewatchMarks, oldLogs, [{ season: 3, episode: 2 }], true);
    expect(calls.find((c) => c.fn === 'addShowLog')!.args[1]).toMatchObject({ tier: null, score: null, rewatch: true });
    const up = calls.find((c) => c.fn === 'updateItem')!.args[1] as Record<string, unknown>;
    expect(up.tier).toBeUndefined(); expect(up.score).toBeUndefined();
  });

  it('a first watch of several seasons of a running show still writes no overall rating (seasons are rated one by one)', async () => {
    const all = [1, 2, 3].flatMap((s) => [seen(s, 1), seen(s, 2)]).slice(0, 5);
    await applyEpisodeMarks(item({ plan_seasons: [1, 2, 3], plan_from: 1, plan_to: 3, tier: 'awesome', score: 4 } as Partial<LibItem>), title('Returning Series'), eps, all, [], [{ season: 3, episode: 2 }], true);
    expect(calls.find((c) => c.fn === 'addShowLog')!.args[1]).toMatchObject({ seasons: [1, 2, 3], tier: null, score: null });
  });
});
