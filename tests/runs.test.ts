import { describe, expect, it } from 'vitest';
import { inRun, ordinal, showRuns } from '../src/lib/runs';
const log = (at: string, key: string | null, extra: Record<string, unknown> = {}) => ({ id: at, watched_at: at, tier: null, score: null, rewatch: !!key && !key.startsWith('1970'), run_key: key, ...extra }) as never;

describe('show viewings', () => {
  it('New Girl: first watch 2023 + a rewatch going on now → two tabs', () => {
    const runs = showRuns([log('2023-09-08T12:00:00Z', '1970-01-01T00:00:00Z', { tier: 'ten', scope: 'show' })], { rewatching: true, since: '2026-11-07T10:00:00Z', playing: true });
    expect(runs.map((r) => r.label)).toEqual(['1st watch · 2023', '2nd watch · Now']);
    expect(runs[1].current).toBe(true); expect(runs[1].logs).toEqual([]);
    expect(inRun('2023-09-05T10:00:00Z', runs, 0)).toBe(true);    // first watch marks
    expect(inRun('2026-11-11T10:00:00Z', runs, 0)).toBe(false);
    expect(inRun('2026-11-11T10:00:00Z', runs, 1)).toBe(true);    // rewatch marks
  });
  it('a show watched four times → four tabs, entries grouped by viewing', () => {
    const runs = showRuns([
      log('2015-05-01T00:00:00Z', '1970-01-01T00:00:00Z'), log('2016-01-01T00:00:00Z', '1970-01-01T00:00:00Z'),
      log('2020-03-01T00:00:00Z', '2020-03-01T00:00:00Z'), log('2020-09-01T00:00:00Z', '2020-03-01T00:00:00Z'),
      log('2023-06-01T00:00:00Z', '2023-06-01T00:00:00Z'), log('2026-11-10T00:00:00Z', '2026-11-01T00:00:00Z')
    ], { rewatching: true, since: '2026-11-01T00:00:00Z', playing: true });
    expect(runs.map((r) => r.label)).toEqual(['1st watch · 2015–16', '2nd watch · 2020', '3rd watch · 2023', '4th watch · Now']);
    expect(runs.map((r) => r.logs.length)).toEqual([2, 2, 1, 1]);
  });
  it('one viewing → one run (no tabs)', () => {
    expect(showRuns([log('2023-09-08T12:00:00Z', null)], { rewatching: false, since: null, playing: false })).toHaveLength(1);
  });
});
describe('show viewings in the order they happened', () => {
  it('an older entry flagged "rewatch" (its own key) and a newer one not flagged: the older is still the 1st watch', () => {
    const runs = showRuns([log('2021-08-01T00:00:00Z', '2021-08-01T00:00:00Z'), log('2026-03-01T00:00:00Z', '1970-01-01T00:00:00Z')], { rewatching: false, since: null, playing: false });
    expect(runs.map((r) => r.label)).toEqual(['1st watch · 2021', '2nd watch · 2026']);
  });
});
describe('ordinals', () => {
  it('1st 2nd 3rd 4th 11th 12th 13th 21st 22nd', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
  });
});
describe('a viewing still open', () => {
  it('a show still airing: the latest viewing reads "2024–Now" (its next season continues it); an ended show keeps its years', () => {
    const logs = [log('2021-09-05T00:00:00Z', '1970-01-01T00:00:00Z'), log('2023-10-14T00:00:00Z', '1970-01-01T00:00:00Z'),
      log('2024-09-30T00:00:00Z', '2023-10-14T00:00:01Z'), log('2026-11-06T00:00:00Z', '2023-10-14T00:00:01Z')];
    expect(showRuns(logs, { rewatching: false, since: null, playing: false, ongoing: true }).map((r) => r.label)).toEqual(['1st watch · 2021–23', '2nd watch · 2024–Now']);
    expect(showRuns(logs, { rewatching: false, since: null, playing: false, ongoing: false }).map((r) => r.label)).toEqual(['1st watch · 2021–23', '2nd watch · 2024–26']);
  });
});
