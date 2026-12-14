import { describe, expect, it } from 'vitest';
import { msCounts, msOpen, msRows, msSourceId } from '../src/lib/myshows';
import { groupTvRows, normalizeScores } from '../src/lib/importer';
import type { MsShow } from '../src/lib/admin';

const show = (id: number, over: Partial<MsShow> = {}): MsShow => ({
  id, title: 'Шоу ' + id, original: 'Show ' + id, year: 2020, image: null, status: 'finished', rating: 4, watched: 10, total: 10,
  match: { sourceId: String(1000 + id), title: 'Show ' + id, year: 2020, posterUrl: null }, candidates: [], ...over
});

describe('MyShows import (admin side)', () => {
  const shows: MsShow[] = [
    show(1),
    show(2, { status: 'watching', watched: 0, rating: 0 }),
    show(3, { match: null, candidates: [{ sourceId: '31', title: 'A', year: 2020, posterUrl: null }, { sourceId: '32', title: 'B', year: 2020, posterUrl: null }] }),
    show(4, { match: null, candidates: [] }),
    show(5, { status: 'cancelled', rating: 2, watched: 3 })
  ];

  it('counts statuses and matches', () => {
    expect(msCounts(shows)).toEqual({ by: { finished: 3, watching: 1, cancelled: 1, later: 0 }, rated: 4, found: 3, unclear: 1, missing: 1 });
  });

  it('unclear shows stay out until picked; a found one can be left out', () => {
    expect(msOpen(shows, {}).map((s) => s.id)).toEqual([3]);
    expect(msSourceId(shows[2], {})).toBeNull();
    expect(msSourceId(shows[2], { 3: '32' })).toBe('32');
    expect(msOpen(shows, { 3: null })).toEqual([]);
    expect(msSourceId(shows[0], { 1: null })).toBeNull();
    expect(msSourceId(shows[3], { 4: '777' })).toBe('777');
  });

  it('builds one row per show for the friend’s email, with the MyShows facts', () => {
    const rows = msRows(shows, { 3: '32', 1: null }, ' Friend@Example.com ');
    expect(rows.map((r) => r.myshows!.sourceId)).toEqual(['1002', '32', '1005']);
    expect(rows.every((r) => r.email === 'friend@example.com')).toBe(true);
    expect(rows[0]).toMatchObject({ title: 'Show 2', score: null, order: 1, myshows: { id: 2, status: 'watching', watched: 0, rating: 0, total: 10 } });
    expect(rows[2]).toMatchObject({ score: 2, order: 4, myshows: { status: 'cancelled', rating: 2, watched: 3 } });
  });

  it('each show is its own group, even with Cyrillic titles of the same year', () => {
    const rows = msRows([show(1, { original: 'Пацанки', year: 2016 }), show(2, { original: 'Импровизация', year: 2016 })], {}, 'f@x.io');
    const groups = groupTvRows(rows);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.rows.length)).toEqual([1, 1]);
    // scores are already 0–5: not halved
    expect(normalizeScores(groups).map((g) => g.rows[0].score)).toEqual([4, 4]);
  });
});
