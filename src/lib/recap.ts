import type { LibItem, LogRow } from './types';
import type { MarkDetail } from './remote';
import type { SteamStats } from './steam';
import { logSeasons, seasonsOf } from './tv';

/** Everything the year recap shows, worked out from your journal, episode marks, library and Steam. */

export type Kind = 'movies' | 'tv' | 'games' | 'books';
export const KIND_OF = (section: string): Kind => (section === 'movies' ? 'movies' : section === 'tv' ? 'tv' : section === 'books' ? 'books' : 'games');
const TIER_RANK: Record<string, number> = { ten: 5, awesome: 4, fine: 3, sobad: 2, filth: 1 };

export interface Pick { item: LibItem; at: string; tier: string | null; score: number | null; label: string; extra?: string; rank?: number; tied?: boolean }
/** A tie you haven't broken yet: these titles share a place. key = which list and which rating. */
export interface Tie { key: string; rank: number; picks: Pick[] }
/** Ties you broke yourself: list key → title ids in the order you picked them. */
export type TieChoices = Record<string, string[]>;

const sig = (p: Pick) => (p.tier ?? '') + ':' + (p.score ?? '');
/** Places in a top list. Same rating = same place ("3="), alphabetical inside, unless you broke the tie (your picks first). */
export function arrange(list: Pick[], key: string, ties: TieChoices): { list: Pick[]; tie: Tie | null } {
  const out: Pick[] = []; let firstTie: Tie | null = null; let pos = 0;
  for (let i = 0; i < list.length;) {
    let j = i; while (j < list.length && sig(list[j]) === sig(list[i])) j++;
    const g = list.slice(i, j), gk = key + '|' + sig(list[i]);
    const chosen = (ties[gk] ?? []).filter((id) => g.some((p) => p.item.title_id === id));
    const P = chosen.map((id) => g.find((p) => p.item.title_id === id)!);
    const R = g.filter((p) => !chosen.includes(p.item.title_id)).sort((a, b) => a.item.title.title.localeCompare(b.item.title.title));
    P.forEach((p) => { pos++; out.push({ ...p, rank: pos, tied: false }); });
    if (R.length) {
      const rank = pos + 1;
      R.forEach((p) => out.push({ ...p, rank, tied: R.length > 1 }));
      pos += R.length;
      if (R.length > 1 && !firstTie) firstTie = { key: gk, rank, picks: R };
    }
    i = j;
  }
  return { list: out, tie: firstTie };
}
export interface Recap {
  year: number;
  total: number;                                  // things finished (not dropped)
  byKind: Record<Kind, number>;
  hours: Record<Kind, number>; totalHours: number;
  episodes: number; pages: number;
  first: Pick | null; last: Pick | null;
  months: number[]; busiest: number; quietest: number;
  tens: Pick[];
  best: Partial<Record<Kind, { winner: Pick; runner: Pick | null; top: Pick[]; count: number; tie: Tie | null }>>;   // top: up to 10, winner first
  bestAll: Partial<Record<Kind, { top: Pick[]; count: number; tie: Tie | null }>>;     // finished and rated this year, released any year
  lovedVsCritics: { pick: Pick; meta: number } | null;   // you loved it, critics didn't
  criticsVsYou: { pick: Pick; meta: number } | null;     // critics loved it, you didn't
  rated: number; generousShare: number; critic: 'generous' | 'strict' | 'balanced';
  tierCounts: Record<string, number>;
  soBad: Pick | null;
  binge: { item: LibItem; day: string; count: number } | null;
  streak: number; activeDays: number;
  nightOwl: number;                               // episodes marked between midnight and 5 am
  dayOne: Pick[];                                 // finished within a week of release
  added: number; finishedAll: number; backlogNow: number; clearYear: number | null; oldestBacklog: { item: LibItem; since: string } | null;
  dropped: Pick[];
  oldest: Pick | null;                            // the oldest thing you finished (by release year)
  steamTop: { item: LibItem; hours: number } | null;
  deckGames: number; pcGames: number;
  platinums: number; perfects: number; rarest: { item: LibItem; name: string; pct: number; icon: string | null } | null;
  persona: { id: string; emoji: string; name: string; why: string };
}

const yearOf = (iso: string | null | undefined) => (iso ? Number(String(iso).slice(0, 4)) : null);
const localDay = (iso: string) => { const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const better = (a: Pick, b: Pick) => (TIER_RANK[b.tier ?? ''] ?? 0) - (TIER_RANK[a.tier ?? ''] ?? 0) || (b.score ?? -1) - (a.score ?? -1) || b.at.localeCompare(a.at);

/** The season of a show entry that came out in the year (for "Show of the year"), or null. */
function seasonOfYear(l: LogRow, year: number): number | null {
  const t = l.library.title;
  const list = logSeasons(l) ?? seasonsOf(t).map((s) => s.n);
  const hit = seasonsOf(t).filter((s) => list.includes(s.n) && yearOf(s.air_date) === year).map((s) => s.n);
  return hit.length ? hit[hit.length - 1] : null;
}
function label(l: LogRow): string {
  if (l.library.section !== 'tv') return l.library.title.title;
  const ls = logSeasons(l);
  return l.library.title.title + (ls && ls.length ? (ls.length === 1 ? ' · Season ' + ls[0] : ' · Seasons ' + ls[0] + '–' + ls[ls.length - 1]) : '');
}
const pickOf = (l: LogRow, lab = label(l)): Pick => ({ item: l.library, at: l.watched_at, tier: l.tier, score: l.score == null ? null : Number(l.score), label: lab });

export function computeRecap(year: number, items: LibItem[], logs: LogRow[], marks: MarkDetail[] | null, steam: Record<number, SteamStats>, now = new Date(), ties: TieChoices = {}): Recap {
  const inYear = (iso: string) => yearOf(iso) === year;
  const all = logs.filter((l) => inYear(l.watched_at));
  const done = all.filter((l) => !l.dropped).sort((a, b) => a.watched_at.localeCompare(b.watched_at));
  const kinds: Kind[] = ['movies', 'tv', 'games', 'books'];
  const byKind = Object.fromEntries(kinds.map((k) => [k, done.filter((l) => KIND_OF(l.library.section) === k).length])) as Record<Kind, number>;
  const ms = (marks ?? []).filter((m) => inYear(m.watched_at));

  // time
  const hours: Record<Kind, number> = { movies: 0, tv: 0, games: 0, books: 0 };
  let pages = 0;
  done.forEach((l) => {
    const t = l.library.title, d = (t.data ?? {}) as { ttb?: { main?: number | null }; pages?: number | null };
    const k = KIND_OF(l.library.section);
    if (k === 'movies') hours.movies += (t.runtime ?? 110) / 60;
    else if (k === 'games') {
      const st = l.library.steam_appid ? steam[l.library.steam_appid] : null;
      hours.games += st && st.playtime_min > 0 && !l.rewatch ? st.playtime_min / 60 : d.ttb?.main ?? 0;
    } else if (k === 'books') { const p = Number((l.library.overrides as { pages?: number } | null)?.pages ?? d.pages ?? 300); pages += p; hours.books += (p * 1.5) / 60; }
  });
  hours.tv = ms.reduce((a, m) => a + m.minutes, 0) / 60;
  const totalHours = Math.round(hours.movies + hours.tv + hours.games + hours.books);

  // months
  const months = Array(12).fill(0);
  done.forEach((l) => months[new Date(l.watched_at).getMonth()]++);
  const lastMonth = year === now.getFullYear() ? now.getMonth() : 11;
  const span = months.slice(0, lastMonth + 1);
  const busiest = span.indexOf(Math.max(...span));
  const quietest = span.indexOf(Math.min(...span));

  // ratings
  const rated = done.filter((l) => l.tier && TIER_RANK[l.tier]);
  const tierCounts: Record<string, number> = { ten: 0, awesome: 0, fine: 0, sobad: 0, filth: 0 };
  rated.forEach((l) => { tierCounts[l.tier!]++; });
  const generousShare = rated.length ? (tierCounts.ten + tierCounts.awesome) / rated.length : 0;
  const critic = generousShare >= 0.5 ? 'generous' : generousShare <= 0.25 ? 'strict' : 'balanced';
  const tens = rated.filter((l) => l.tier === 'ten').map((l) => pickOf(l)).sort(better);
  const soBad = rated.filter((l) => l.tier === 'sobad').map((l) => pickOf(l)).sort(better)[0] ?? null;

  // best of the year: released this year, finished and rated this year
  const best: Recap['best'] = {};
  kinds.forEach((k) => {
    const c = rated.filter((l) => KIND_OF(l.library.section) === k).map((l) => {
      const t = l.library.title;
      if (k === 'tv') { const s = seasonOfYear(l, year); return s == null ? null : pickOf(l, t.title + ' · Season ' + s); }
      return (yearOf(t.release_date) ?? t.year) === year ? pickOf(l) : null;
    }).filter((x): x is Pick => !!x);
    // one entry per title (a rewatch doesn't count twice)
    const seen = new Set<string>(); const list = c.sort(better).filter((p) => (seen.has(p.item.title_id) ? false : (seen.add(p.item.title_id), true)));
    const a = arrange(list, 'best-' + k, ties);
    if (list.length) best[k] = { winner: a.list[0], runner: a.list[1] ?? null, top: a.list.slice(0, 10), count: list.length, tie: a.tie && a.tie.rank <= 10 ? a.tie : null };
  });

  const bestAll: Recap['bestAll'] = {};
  kinds.forEach((k) => {
    const seen = new Set<string>();
    const list = rated.filter((l) => KIND_OF(l.library.section) === k).map((l) => pickOf(l)).sort(better)
      .filter((p) => (seen.has(p.item.title_id) ? false : (seen.add(p.item.title_id), true)));
    const a = arrange(list, 'all-' + k, ties);
    if (list.length) bestAll[k] = { top: a.list.slice(0, 10), count: list.length, tie: a.tie && a.tie.rank <= 10 ? a.tie : null };
  });

  // you vs the critics (Metascore): your rating as 0–100
  const mine = (p: Pick) => (p.score != null ? p.score * 20 : (TIER_RANK[p.tier ?? ''] ?? 0) * 20);
  const withMeta = rated.map((l) => pickOf(l)).filter((p) => p.item.title.metascore != null);
  const gaps = withMeta.map((p) => ({ pick: p, meta: p.item.title.metascore!, gap: mine(p) - p.item.title.metascore! }));
  const loved = gaps.filter((g) => g.gap >= 25).sort((a, b) => b.gap - a.gap)[0];
  const hated = gaps.filter((g) => g.gap <= -25).sort((a, b) => a.gap - b.gap)[0];

  // days: streak and binge
  const days = new Set<string>([...done.map((l) => localDay(l.watched_at)), ...ms.map((m) => localDay(m.watched_at))]);
  const sortedDays = [...days].sort();
  let streak = 0, run = 0, prev: number | null = null;
  sortedDays.forEach((d) => { const t = new Date(d + 'T12:00:00').getTime(); run = prev != null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1; streak = Math.max(streak, run); prev = t; });
  const perDay = new Map<string, number>();
  ms.forEach((m) => { const k = m.library_id + '|' + localDay(m.watched_at); perDay.set(k, (perDay.get(k) ?? 0) + 1); });
  let binge: Recap['binge'] = null;
  // a pile of marks all at the same second is a bulk "mark season watched", not a binge: count only marks spread over time
  const stamps = new Map<string, Set<string>>();
  ms.forEach((m) => { const k = m.library_id + '|' + localDay(m.watched_at); const s = stamps.get(k) ?? new Set<string>(); s.add(m.watched_at.slice(0, 16)); stamps.set(k, s); });
  for (const [k, n] of perDay) {
    const spread = stamps.get(k)!.size;
    if (spread < Math.min(n, 3)) continue;
    const cur = binge as Recap['binge'];
    if (!cur || n > cur.count) { const [lid, day] = k.split('|'); const it = items.find((i) => i.id === lid); if (it) binge = { item: it, day, count: n }; }
  }
  const nightOwl = ms.filter((m) => { const h = new Date(m.watched_at).getHours(); return h >= 0 && h < 5; }).length;

  // day one: within a week of release (shows: of the season's premiere, two weeks)
  const dayOne = done.filter((l) => {
    const t = l.library.title;
    const rel = l.library.section === 'tv' ? (() => { const ls = logSeasons(l); const s = seasonsOf(t).find((x) => ls?.includes(x.n) && yearOf(x.air_date) === year); return s?.air_date ?? null; })() : t.release_date;
    if (!rel) return false;
    const gap = (new Date(l.watched_at).getTime() - new Date(rel + 'T00:00:00').getTime()) / 864e5;
    return gap >= 0 && gap <= (l.library.section === 'tv' ? 60 : 7);
  }).map((l) => pickOf(l));

  // backlog
  const created = (i: LibItem) => (i as LibItem & { created_at?: string }).created_at ?? null;
  const added = items.filter((i) => inYear(created(i) ?? '')).length;
  const backlog = items.filter((i) => i.status === 'backlog');
  const finishedAll = done.length;
  const dayOfYear = Math.max(1, Math.round((Math.min(now.getTime(), new Date(year, 11, 31).getTime()) - new Date(year, 0, 1).getTime()) / 864e5));
  const perYear = (finishedAll / dayOfYear) * 365;
  const clearYear = perYear > 0 ? year + Math.ceil(backlog.length / perYear) : null;
  const oldestB = backlog.filter((i) => created(i)).sort((a, b) => created(a)!.localeCompare(created(b)!))[0];

  // dropped, oldest
  const dropped = all.filter((l) => l.dropped).map((l) => pickOf(l));
  const oldest = done.filter((l) => l.library.title.year || l.library.title.release_date)
    .sort((a, b) => (a.library.title.year ?? yearOf(a.library.title.release_date) ?? 9999) - (b.library.title.year ?? yearOf(b.library.title.release_date) ?? 9999))[0];

  // games: Steam, trophies
  const games = done.filter((l) => KIND_OF(l.library.section) === 'games');
  const gameItems = [...new Map(games.map((l) => [l.library.id, l.library])).values()];
  let steamTop: Recap['steamTop'] = null, deckGames = 0, pcGames = 0, rarest: Recap['rarest'] = null;
  for (const it of gameItems) {
    const st = it.steam_appid ? steam[it.steam_appid] : null;
    if (!st) continue;
    const h = st.playtime_min / 60;
    if (h > 0 && (!steamTop || h > (steamTop as NonNullable<Recap['steamTop']>).hours)) steamTop = { item: it, hours: h };
    if (st.playtime_deck_min > st.playtime_min / 2) deckGames++; else if (st.playtime_min > 0) pcGames++;
    const r = st.ach_rarest;
    if (r && r.pct != null && (!rarest || r.pct < (rarest as NonNullable<Recap['rarest']>).pct)) rarest = { item: it, name: r.name, pct: r.pct, icon: r.icon };
  }
  const platinums = gameItems.filter((i) => i.platinum).length;
  const perfects = gameItems.filter((i) => i.steam_complete).length;

  // persona
  const share = (k: Kind) => (done.length ? byKind[k] / done.length : 0);
  const rewatches = done.filter((l) => l.rewatch).length;
  const old = done.filter((l) => (l.library.title.year ?? yearOf(l.library.title.release_date) ?? year) < year - 15).length;
  const personas: [boolean, Recap['persona']][] = [
    [platinums + perfects >= 3, { id: 'hunter', emoji: '🏆', name: 'The trophy hunter', why: platinums + perfects + ' games completed to the last achievement' }],
    [streak >= 14 || (binge?.count ?? 0) >= 8, { id: 'marathoner', emoji: '🍿', name: 'The marathoner', why: binge ? binge.count + ' episodes of ' + binge.item.title.title + ' in one day' : streak + ' days in a row' }],
    [share('books') >= 0.35, { id: 'bookworm', emoji: '📚', name: 'The bookworm', why: byKind.books + ' books, ' + pages.toLocaleString('en-GB') + ' pages' }],
    [hours.games >= Math.max(hours.movies, hours.tv, hours.books) && hours.games > 50, { id: 'gamer', emoji: '🎮', name: 'The seasoned gamer', why: Math.round(hours.games) + ' hours of games' }],
    [rewatches + old >= Math.max(5, done.length * 0.3), { id: 'nostalgic', emoji: '🔁', name: 'The nostalgic', why: [rewatches ? rewatches + (rewatches === 1 ? ' rewatch or replay' : ' rewatches and replays') : '', old ? old + (old === 1 ? ' classic' : ' classics') + ' from 15+ years ago' : ''].filter(Boolean).join(', ') }],
    [dayOne.length >= 5, { id: 'dayone', emoji: '⚡', name: 'The day-one fan', why: dayOne.length + ' things within days of release' }],
    [dropped.length >= Math.max(5, done.length * 0.2), { id: 'ruthless', emoji: '🗑', name: 'The ruthless one', why: dropped.length + ' things dropped without regret' }]
  ];
  const persona = personas.find(([ok]) => ok)?.[1] ?? { id: 'omnivore', emoji: '🌀', name: 'The omnivore', why: 'a bit of everything: ' + kinds.filter((k) => byKind[k]).map((k) => byKind[k] + ' ' + k).join(', ') };

  return {
    year, total: done.length, byKind, hours, totalHours, episodes: ms.length, pages,
    first: done[0] ? pickOf(done[0]) : null, last: done.length ? pickOf(done[done.length - 1]) : null,
    months, busiest, quietest, tens, best, bestAll,
    lovedVsCritics: loved ? { pick: loved.pick, meta: loved.meta } : null, criticsVsYou: hated ? { pick: hated.pick, meta: hated.meta } : null,
    rated: rated.length, generousShare, critic, tierCounts, soBad, binge, streak, activeDays: days.size, nightOwl, dayOne,
    added, finishedAll, backlogNow: backlog.length, clearYear, oldestBacklog: oldestB ? { item: oldestB, since: created(oldestB)! } : null,
    dropped, oldest: oldest ? pickOf(oldest) : null, steamTop, deckGames, pcGames, platinums, perfects, rarest, persona
  };
}

/** Fun units for big numbers. */
export function funUnits(r: Recap): string[] {
  const out: string[] = [];
  if (r.totalHours >= 48) out.push(Math.round(r.totalHours / 24) + ' days without sleep');
  if (r.pages >= 1225) out.push((Math.round((r.pages / 1225) * 10) / 10).toString().replace(/\.0$/, '') + '× War and Peace');
  if (r.episodes >= 22) out.push(Math.round(r.episodes / 22) + ' seasons of The Simpsons');
  if (r.hours.movies >= 9) out.push(Math.round(r.hours.movies / 9) + '× the whole Lord of the Rings, extended');
  return out;
}

/** Which year's recap is on now: December → this year, January → last year, otherwise none. */
export function recapYear(now = new Date()): number | null {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0) return now.getFullYear() - 1;
  return null;
}
