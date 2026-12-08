import { describe, expect, it } from 'vitest';
import { computeRecap, funUnits, recapYear } from '../src/lib/recap';
import type { LibItem, LogRow, Title } from '../src/lib/types';
import type { MarkDetail } from '../src/lib/remote';

let id = 0;
const title = (o: Partial<Title> = {}): Title => ({
  id: 't' + ++id, kind: 'movie', source: 'tmdb', source_id: String(id), imdb_id: null, title: 'T' + id, release_date: null, year: null, runtime: 100,
  directors: [], genres: [], overview: null, poster_url: null, backdrop_url: null, metascore: null, imdb_rating: null, data: {}, ...o
});
const item = (section: LibItem['section'], t: Partial<Title> = {}, o: Partial<LibItem> = {}): LibItem => {
  const tt = title(t);
  return { id: 'l' + ++id, title_id: tt.id, section, status: 'done', up_next: false, position: 0, tier: null, score: null, overrides: {}, title: tt, ...o } as LibItem;
};
const log = (it: LibItem, at: string, o: Partial<LogRow> = {}): LogRow => ({
  id: 'g' + ++id, library_id: it.id, scope: 'item', season_from: null, season_to: null, watched_at: at, tier: null, score: null, rewatch: false, position: null, library: it, ...o
});
const NOW = new Date('2026-12-20T12:00:00');

describe('year recap', () => {
  it('counts only the year, without dropped, by kind', () => {
    const m = item('movies'), g = item('console', { kind: 'game' }), b = item('books');
    const r = computeRecap(2026, [m, g, b], [
      log(m, '2026-03-01T20:00:00Z'), log(m, '2025-12-31T20:00:00Z'), log(g, '2026-05-01T20:00:00Z'), log(b, '2026-06-01T10:00:00Z', { dropped: true })
    ], [], {}, NOW);
    expect(r.total).toBe(2);
    expect(r.byKind).toEqual({ movies: 1, tv: 0, games: 1, books: 0 });
    expect(r.dropped.length).toBe(1);
    expect(r.first?.item.id).toBe(m.id);
    expect(r.last?.item.id).toBe(g.id);
  });

  it('best of the year: released this year, tier first, then score; same rating = shared place', () => {
    const a = item('movies', { release_date: '2026-02-01', title: 'A' }), b = item('movies', { release_date: '2026-03-01', title: 'B' });
    const c = item('movies', { release_date: '2026-04-01', title: 'C' }), old = item('movies', { release_date: '2020-01-01', title: 'Old' });
    const r = computeRecap(2026, [a, b, c, old], [
      log(a, '2026-05-01T20:00:00Z', { tier: 'awesome', score: 4.5 }),
      log(b, '2026-06-01T20:00:00Z', { tier: 'ten', score: 4.75 }),
      log(c, '2026-07-01T20:00:00Z', { tier: 'ten', score: 4.75 }),
      log(old, '2026-07-02T20:00:00Z', { tier: 'ten', score: 5 })
    ], [], {}, NOW);
    expect(r.best.movies?.top.map((p) => p.item.title.title + ' ' + p.rank + (p.tied ? '=' : ''))).toEqual(['B 1=', 'C 1=', 'A 3']);   // B and C share #1
    expect(r.best.movies?.tie?.rank).toBe(1);
    expect(r.best.movies?.count).toBe(3);                         // the 2020 movie doesn't count
    expect(r.best.games).toBeUndefined();                         // no slide when nothing qualifies
    expect(r.bestAll.movies?.top.map((p) => p.item.title.title)).toEqual(['Old', 'B', 'C', 'A']);   // any year: the 2020 movie leads (10, score 5)
    expect(r.bestAll.movies?.count).toBe(4);
  });

  it('breaking a tie: your pick goes first, the rest keep sharing', () => {
    const mk = (t: string) => item('movies', { release_date: '2026-02-01', title: t });
    const [p, q, r0, s0] = ['P', 'Q', 'R', 'S'].map(mk);
    const logs = [p, q, r0, s0].map((x, k) => log(x, `2026-0${k + 1}-01T12:00:00Z`, { tier: 'ten', score: 5 }));
    const before = computeRecap(2026, [p, q, r0, s0], logs, [], {}, NOW);
    expect(before.best.movies?.top.map((x) => x.rank + (x.tied ? '=' : ''))).toEqual(['1=', '1=', '1=', '1=']);
    const key = before.best.movies!.tie!.key;
    const after = computeRecap(2026, [p, q, r0, s0], logs, [], {}, NOW, { [key]: [s0.title_id] });
    expect(after.best.movies?.winner.item.title.title).toBe('S');
    expect(after.best.movies?.top.map((x) => x.item.title.title + ' ' + x.rank + (x.tied ? '=' : ''))).toEqual(['S 1', 'P 2=', 'Q 2=', 'R 2=']);
    expect(after.best.movies?.tie?.rank).toBe(2);
    const done = computeRecap(2026, [p, q, r0, s0], logs, [], {}, NOW, { [key]: [s0.title_id, r0.title_id, q.title_id] });
    expect(done.best.movies?.top.map((x) => x.item.title.title + ' ' + x.rank)).toEqual(['S 1', 'R 2', 'Q 3', 'P 4']);
    expect(done.best.movies?.tie).toBeNull();
  });

  it('show of the year is the season that aired this year', () => {
    const s = item('tv', { kind: 'tv', title: 'Show', data: { seasons: [{ n: 1, name: 'S1', air_date: '2024-01-01', episode_count: 8 }, { n: 2, name: 'S2', air_date: '2026-04-01', episode_count: 8 }] } });
    const r = computeRecap(2026, [s], [
      log(s, '2026-01-10T20:00:00Z', { scope: 'season', season_from: 1, season_to: 1, tier: 'ten' }),
      log(s, '2026-06-10T20:00:00Z', { scope: 'season', season_from: 2, season_to: 2, tier: 'awesome' })
    ], [], {}, NOW);
    expect(r.best.tv?.winner.label).toBe('Show · Season 2');
    expect(r.best.tv?.count).toBe(1);
  });

  it('binge ignores a bulk "mark season" (all marks at the same moment)', () => {
    const s = item('tv', { kind: 'tv' }), t = item('tv', { kind: 'tv' });
    const bulk: MarkDetail[] = Array.from({ length: 10 }, (_, k) => ({ watched_at: '2026-02-01T18:00:00Z', minutes: 40, library_id: s.id, season: 1, episode: k + 1 }));
    const real: MarkDetail[] = Array.from({ length: 5 }, (_, k) => ({ watched_at: `2026-03-01T1${k}:00:00Z`, minutes: 30, library_id: t.id, season: 1, episode: k + 1 }));
    const r = computeRecap(2026, [s, t], [], [...bulk, ...real], {}, NOW);
    expect(r.binge?.item.id).toBe(t.id);
    expect(r.binge?.count).toBe(5);
    expect(r.episodes).toBe(15);
    expect(Math.round(r.hours.tv * 60)).toBe(10 * 40 + 5 * 30);
  });

  it('streak counts consecutive days', () => {
    const m = item('movies');
    const r = computeRecap(2026, [m], ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-05'].map((d) => log(m, d + 'T12:00:00Z')), [], {}, NOW);
    expect(r.streak).toBe(3);
    expect(r.activeDays).toBe(4);
  });

  it('you vs critics needs a real gap', () => {
    const a = item('movies', { metascore: 40 }), b = item('movies', { metascore: 90 }), c = item('movies', { metascore: 80 });
    const r = computeRecap(2026, [a, b, c], [
      log(a, '2026-01-01T12:00:00Z', { tier: 'ten', score: 5 }), log(b, '2026-01-02T12:00:00Z', { tier: 'fine', score: 2.5 }), log(c, '2026-01-03T12:00:00Z', { tier: 'awesome', score: 4 })
    ], [], {}, NOW);
    expect(r.lovedVsCritics?.pick.item.id).toBe(a.id);
    expect(r.criticsVsYou?.pick.item.id).toBe(b.id);
  });

  it('persona: trophy hunter wins with 3 completed games; otherwise omnivore', () => {
    const gs = [1, 2, 3].map(() => item('console', { kind: 'game' }, { platinum: true }));
    const r = computeRecap(2026, gs, gs.map((g, k) => log(g, `2026-0${k + 1}-01T12:00:00Z`)), [], {}, NOW);
    expect(r.persona.id).toBe('hunter');
    const m = item('movies');
    expect(computeRecap(2026, [m], [log(m, '2026-01-01T12:00:00Z')], [], {}, NOW).persona.id).toBe('omnivore');
  });

  it('backlog: added, grew, clear year', () => {
    const done = item('movies', {}, { created_at: '2026-01-01T00:00:00Z' } as Partial<LibItem>);
    const waiting = [1, 2, 3, 4].map(() => item('movies', {}, { status: 'backlog', created_at: '2026-02-01T00:00:00Z' } as Partial<LibItem>));
    const r = computeRecap(2026, [done, ...waiting], [log(done, '2026-03-01T12:00:00Z')], [], {}, NOW);
    expect(r.added).toBe(5);
    expect(r.backlogNow).toBe(4);
    expect(r.clearYear).toBeGreaterThan(2026);
  });

  it('empty year does not crash', () => {
    const r = computeRecap(2026, [], [], null, {}, NOW);
    expect(r.total).toBe(0);
    expect(r.persona.id).toBe('omnivore');
    expect(funUnits(r)).toEqual([]);
  });

  it('recap season: December this year, January last year', () => {
    expect(recapYear(new Date('2026-12-07'))).toBe(2026);
    expect(recapYear(new Date('2027-01-15'))).toBe(2026);
    expect(recapYear(new Date('2027-02-01'))).toBeNull();
  });
});
