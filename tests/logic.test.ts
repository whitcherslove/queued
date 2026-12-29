import { describe, expect, it } from 'vitest';
import { matchLibrary, moveBy, moveId, newHits, nextPosition, releaseText, runtimeText, sortLogs, splitBacklog, topPosition } from '../src/lib/logic';
import type { LibItem, LogRow } from '../src/lib/types';

const title = (id: string, name: string, extra: Partial<LibItem['title']> = {}) => ({
  id: 't' + id, kind: 'movie' as const, source: 'tmdb', source_id: 's' + id, imdb_id: null, title: name, release_date: null, year: null, runtime: null,
  directors: [], genres: [], overview: null, poster_url: null, backdrop_url: null, metascore: null, imdb_rating: null, data: {}, ...extra
});
const lib = (id: string, name: string, pos: number, upNext = false): LibItem => ({ id, title_id: 't' + id, section: 'movies', status: 'backlog', up_next: upNext, position: pos, tier: null, score: null, overrides: {}, title: title(id, name) });

describe('formatting', () => {
  it('release date and runtime', () => {
    expect(releaseText('2019-11-22', 2019)).toBe('22 Nov 2019');
    expect(releaseText(null, 2010)).toBe('2010');
    expect(runtimeText(103)).toBe('1h 43m');
    expect(runtimeText(null)).toBe('');
  });
});

describe('ordering', () => {
  it('moves ids', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(moveBy(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveBy(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
  it('splits backlog into up next and the rest by position', () => {
    const r = splitBacklog([lib('1', 'A', 3), lib('2', 'B', 1, true), lib('3', 'C', 2)]);
    expect(r.next.map((i) => i.id)).toEqual(['2']);
    expect(r.rest.map((i) => i.id)).toEqual(['3', '1']);
    expect(nextPosition([lib('1', 'A', 3), lib('2', 'B', 7)])).toBe(8);
    expect(topPosition([lib('1', 'A', 3), lib('2', 'B', 7)])).toBe(2);
    expect(topPosition([])).toBe(0);
  });
  it('sorts logs by date unless a custom order exists', () => {
    const l = (id: string, d: string, p: number | null) => ({ id, watched_at: d, position: p } as LogRow);
    expect(sortLogs([l('a', '2026-01-01', null), l('b', '2026-05-01', null)]).map((x) => x.id)).toEqual(['b', 'a']);
    expect(sortLogs([l('a', '2026-01-01', 1), l('b', '2026-05-01', 2)]).map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('search', () => {
  it('matches your lists and hides owned TMDB hits', () => {
    const items = [lib('1', 'Frozen', 1), lib('2', 'Frozen II', 2)];
    expect(matchLibrary(items, 'froz').length).toBe(2);
    expect(matchLibrary(items, 'v').length).toBe(0);
    expect(matchLibrary(items, '').length).toBe(0);
    const hits = [{ sourceId: 's1', title: 'Frozen', year: 2013, releaseDate: null, posterUrl: null }, { sourceId: 's9', title: 'Frozen Fever', year: 2015, releaseDate: null, posterUrl: null }];
    expect(newHits(hits, items).map((h) => h.sourceId)).toEqual(['s9']);
  });

  it('hides books you have, whichever way the search spells them', () => {
    const book = (id: string, source: string, source_id: string, data: Record<string, unknown> = {}) => {
      const it = lib(id, 'Book ' + id, 1); return { ...it, title: { ...it.title, kind: 'book', source, source_id, data } } as unknown as typeof it;
    };
    const items = [book('1', 'hardcover', '123'), book('2', 'openlibrary', 'OL9W', { hc_ref: 'hc:777' }), book('3', 'google', 'gbX')];
    const hit = (sourceId: string) => ({ sourceId, title: sourceId, year: 2000, releaseDate: null, posterUrl: null });
    const hits = [hit('hc:123'), hit('ol:OL9W'), hit('hc:777'), hit('gb:gbX'), hit('hc:555'), hit('hc:999')];
    // hc:999 is the Hardcover twin of a Google book you have (the search gives that as its altRef)
    const alt = (id: string) => (id === 'hc:999' ? 'gb:gbX' : null);
    expect(newHits(hits, items, alt).map((h) => h.sourceId)).toEqual(['hc:555']);
  });
});

import { diffOverrides, latestLog, merged, money, parseNum, longDate } from '../src/lib/logic';
describe('card helpers', () => {
  const base = title('1', 'Frozen', { metascore: 75, genres: ['Animation'] });
  it('applies and diffs overrides', () => {
    expect(merged(base, { metascore: 80 }).metascore).toBe(80);
    expect(diffOverrides(base, { title: 'Frozen', metascore: 75, genres: ['Animation'] })).toEqual({});
    expect(diffOverrides(base, { title: 'Frozen!', metascore: 75 })).toEqual({ title: 'Frozen!' });
  });
  it('picks the latest log', () => {
    expect(latestLog([{ id: 'a', watched_at: '2026-01-01', tier: null, score: null, rewatch: false }, { id: 'b', watched_at: '2026-03-01', tier: null, score: null, rewatch: true }])?.id).toBe('b');
    expect(latestLog([])).toBeNull();
  });
  it('formats money and dates, parses numbers', () => {
    expect(money(150000000)).toBe('$150M');
    expect(money(1280000000)).toBe('$1.28B');
    expect(money(0)).toBe('');
    expect(longDate('2026-10-17T20:00:00Z')).toBe('October 17, 2026');
    expect(parseNum('6,8', 10, 0.1).n).toBeCloseTo(6.8);
    expect(parseNum('120', 100, 1).ok).toBe(false);
    expect(parseNum('', 100, 1)).toEqual({ ok: true, n: null });
  });
});

import { localDay as ld, withLocalDay as wld } from '../src/lib/logic';
describe('local dates', () => {
  it('moves a timestamp to another local day and reads it back', () => {
    const iso = new Date(2026, 9, 28, 1, 30).toISOString();   // 01:30 local — may be the previous day in UTC
    expect(ld(iso)).toBe('2026-10-28');
    const moved = wld(iso, '2026-10-05');
    expect(ld(moved)).toBe('2026-10-05');
    expect(new Date(moved).getHours()).toBe(1);
    expect(ld('2026-10-05')).toBe('2026-10-05');
  });
});

import { metacriticSearch } from '../src/lib/logic';
describe('metacritic', () => {
  it('builds search links per category', () => {
    expect(metacriticSearch('mario', 'movie')).toBe('https://www.metacritic.com/search/mario?category=2');
    expect(metacriticSearch('mario', 'tv')).toBe('https://www.metacritic.com/search/mario?category=1');
    expect(metacriticSearch('mario', 'game')).toBe('https://www.metacritic.com/search/mario?category=13');
    expect(metacriticSearch('The Bear', 'tv')).toBe('https://www.metacritic.com/search/The%20Bear?category=1');
  });
});

import { shortCountries } from '../src/lib/logic';
describe('countries', () => {
  it('shortens long names and codes', () => {
    expect(shortCountries(['United States of America', 'United Kingdom'])).toBe('USA, UK');
    expect(shortCountries(['US', 'GB'])).toBe('USA, UK');
    expect(shortCountries(['France'])).toBe('France');
    expect(shortCountries(null)).toBe('');
  });
});

describe('status override', () => {
  it('your "ended" wins over TMDB', () => {
    const base = title('9', 'Wellington Paranormal', { data: { status: 'Returning Series', seasons: [] } });
    expect((merged(base, { status: 'Ended' }).data as { status: string }).status).toBe('Ended');
    expect((merged(base, {}).data as { status: string }).status).toBe('Returning Series');
  });
});

import { movieState } from '../src/lib/movie';
describe('movie state', () => {
  const t = (d: string | null) => ({ release_date: d, year: d ? +d.slice(0, 4) : null });
  it('backlog sections and watched states', () => {
    expect(movieState({ status: 'backlog', up_next: true }, t('2001-01-01'), null, '2026-10-30')).toBe('upNext');
    expect(movieState({ status: 'backlog', up_next: false }, t('2026-12-18'), null, '2026-10-30')).toBe('comingSoon');
    expect(movieState({ status: 'backlog', up_next: false }, t('2026-03-01'), null, '2026-10-30')).toBe('outNow');
    expect(movieState({ status: 'backlog', up_next: false }, t('2019-03-01'), null, '2026-10-30')).toBe('backlog');
    expect(movieState({ status: 'done', up_next: false }, t('2019-03-01'), { dropped: true })).toBe('didntFinish');
    expect(movieState({ status: 'dropped', up_next: false }, t('2019-03-01'), null)).toBe('dropped');
  });
});

import { metascoreColor, C_BAD, C_GOOD, C_MID } from '../src/lib/scores';
describe('metascore colours', () => {
  it('movies and TV', () => {
    expect([81, 61, 60, 40, 39, 0].map((v) => metascoreColor(v))).toEqual([C_GOOD, C_GOOD, C_MID, C_MID, C_BAD, C_BAD]);
  });
  it('games', () => {
    expect([90, 75, 74, 50, 49, 0].map((v) => metascoreColor(v, true))).toEqual([C_GOOD, C_GOOD, C_MID, C_MID, C_BAD, C_BAD]);
  });
});

import { needsRefresh } from '../src/lib/logic';
describe('refresh policy', () => {
  const now = new Date('2026-11-05T12:00:00Z').getTime();
  it('recent or unreleased: daily; old: monthly', () => {
    expect(needsRefresh({ release_date: '2026-11-19', fetched_at: '2026-11-04T10:00:00Z' }, now)).toBe(true);
    expect(needsRefresh({ release_date: '2026-11-19', fetched_at: '2026-11-05T10:00:00Z' }, now)).toBe(false);
    expect(needsRefresh({ release_date: null, fetched_at: '2026-11-03T10:00:00Z' }, now)).toBe(true);
    expect(needsRefresh({ release_date: '2010-05-01', fetched_at: '2026-10-20T10:00:00Z' }, now)).toBe(false);
    expect(needsRefresh({ release_date: '2010-05-01', fetched_at: '2026-09-20T10:00:00Z' }, now)).toBe(true);
  });
});

describe('journal order', () => {
  it('two finished the same day: the later one is on top, also after a custom order', () => {
    const l = (id: string, at: string, position: number | null) => ({ id, watched_at: at, position }) as never;
    expect(sortLogs([l('a', '2026-11-14T10:00:00Z', null), l('b', '2026-11-14T15:00:00Z', null)]).map((x: { id: string }) => x.id)).toEqual(['b', 'a']);
    expect(sortLogs([l('old', '2026-01-01T00:00:00Z', 0), l('a', '2026-11-14T10:00:00Z', null), l('b', '2026-11-14T15:00:00Z', null)]).map((x: { id: string }) => x.id)).toEqual(['b', 'a', 'old']);
  });
});

describe('same day, picked later', () => {
  it('Crash Course logged after Left 4 Dead (its date picked the next day) is on top', () => {
    const l = (id: string, at: string, created: string) => ({ id, watched_at: at, created_at: created, position: null }) as never;
    const out = sortLogs([l('l4d', '2026-11-14T16:23:00Z', '2026-11-14T16:23:03Z'), l('cc', '2026-11-14T11:28:59Z', '2026-11-15T11:28:59Z')]);
    expect(out.map((x: { id: string }) => x.id)).toEqual(['cc', 'l4d']);
  });
});
