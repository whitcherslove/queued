// Queued · import — bring AppSheet rows into the library
// actions: 'movies' (import groups for the caller), 'pending' (store other people's rows by email), 'claim' (take your pending rows),
//          'myshows' (admin: load a public MyShows profile and match it to TMDB)
// Secrets: TMDB_API_KEY, OMDB_API_KEY, optional ADMIN_EMAIL (only this account may store rows for other people)
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const IMG = 'https://image.tmdb.org/t/p/';
const TIER: Record<string, string> = { '10 out of 10': 'ten', 'awesome': 'awesome', 'this is fine': 'fine', "so bad it's good": 'sobad', 'so bad it’s good': 'sobad', 'fucking filth': 'filth', 'dropped': 'dropped' };

interface Row { title: string; year: number | null; imdbId: string | null; rating: string | null; score: number | null; watchedAt: string | null; rewatch: boolean; metascore: number | null; imdb: number | null; ask: string | null; answer: string | null; order: number }
interface Group { key: string; sourceId?: string; imdbId?: string | null; title: string; year: number | null; rows: Row[] }

function tmdb(path: string, params: Record<string, string> = {}) {
  const key = Deno.env.get('TMDB_API_KEY') ?? '';
  const url = new URL('https://api.themoviedb.org/3' + path);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; else url.searchParams.set('api_key', key);
  return fetch(url, { headers }).then((r) => (r.ok ? r.json() : null));
}
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const num = (v: unknown) => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : null; };

async function resolve(g: Group): Promise<{ id?: string; candidates?: unknown[] }> {
  if (g.sourceId) return { id: g.sourceId };
  if (g.imdbId) {
    const f = await tmdb('/find/' + g.imdbId, { external_source: 'imdb_id' });
    const m = f?.movie_results?.[0];
    if (m) return { id: String(m.id) };
  }
  const params: Record<string, string> = { query: g.title, include_adult: 'false', language: 'en-US' };
  if (g.year) params.primary_release_year = String(g.year);
  let res = (await tmdb('/search/movie', params))?.results ?? [];
  if (!res.length && g.year) res = (await tmdb('/search/movie', { query: g.title, include_adult: 'false', language: 'en-US' }))?.results ?? [];
  const exact = res.filter((m: any) => norm(m.title) === norm(g.title) || norm(m.original_title ?? '') === norm(g.title));
  const sameYear = (m: any) => !g.year || String(m.release_date ?? '').startsWith(String(g.year));
  const strong = exact.filter(sameYear);
  if (strong.length === 1) return { id: String(strong[0].id) };
  if (strong.length === 0 && exact.length === 1 && res.length <= 3) return { id: String(exact[0].id) };
  return { candidates: res.slice(0, 4).map((m: any) => ({ sourceId: String(m.id), title: m.title, year: m.release_date ? Number(m.release_date.slice(0, 4)) : null, posterUrl: m.poster_path ? IMG + 'w185' + m.poster_path : null })) };
}

async function fetchTitle(db: any, id: string) {
  const { data: cached } = await db.from('titles').select('*').eq('kind', 'movie').eq('source', 'tmdb').eq('source_id', id).maybeSingle();
  if (cached) return cached;
  const m = await tmdb('/movie/' + id, { language: 'en-US', append_to_response: 'credits,external_ids' });
  if (!m) throw new Error('TMDB movie ' + id + ' not found');
  const imdbId = m.imdb_id || m.external_ids?.imdb_id || null;
  let parts: unknown[] = [];
  if (m.belongs_to_collection?.id) {
    const c = await tmdb('/collection/' + m.belongs_to_collection.id, { language: 'en-US' });
    parts = (c?.parts ?? []).filter((p: any) => p.release_date).sort((a: any, b: any) => String(a.release_date).localeCompare(String(b.release_date)))
      .map((p: any) => ({ sourceId: String(p.id), title: p.title, year: Number(String(p.release_date).slice(0, 4)), posterUrl: p.poster_path ? IMG + 'w185' + p.poster_path : null }));
  }
  let metascore: number | null = null, imdbRating: number | null = null;
  const ok = Deno.env.get('OMDB_API_KEY');
  if (imdbId && ok) { const o = await fetch(`https://www.omdbapi.com/?i=${imdbId}&apikey=${ok}`); if (o.ok) { const oj = await o.json(); metascore = num(oj.Metascore); imdbRating = num(oj.imdbRating); } }
  const row = {
    kind: 'movie', source: 'tmdb', source_id: String(m.id), imdb_id: imdbId, title: m.title, release_date: m.release_date || null,
    year: m.release_date ? Number(m.release_date.slice(0, 4)) : null, runtime: m.runtime || null,
    directors: (m.credits?.crew ?? []).filter((c: any) => c.job === 'Director').map((c: any) => c.name), genres: (m.genres ?? []).map((g: any) => g.name),
    overview: m.overview || null, poster_url: m.poster_path ? IMG + 'w342' + m.poster_path : null, backdrop_url: m.backdrop_path ? IMG + 'w1280' + m.backdrop_path : null,
    metascore: metascore !== null ? Math.round(metascore) : null, imdb_rating: imdbRating,
    data: { cast: (m.credits?.cast ?? []).slice(0, 8).map((c: any) => ({ name: c.name, role: c.character })), collection: m.belongs_to_collection ? { id: m.belongs_to_collection.id, name: m.belongs_to_collection.name, parts } : null,
      countries: (m.production_countries ?? []).map((c: any) => c.name), language: m.original_language, budget: m.budget || null, revenue: m.revenue || null },
    fetched_at: new Date().toISOString()
  };
  const { data, error } = await db.from('titles').upsert(row, { onConflict: 'kind,source,source_id' }).select('*').single();
  if (error) throw error;
  return data;
}

async function importGroup(admin: any, user: any, uid: string, g: Group, basePos: number) {
  const r = await resolve(g);
  if (!r.id && g.imdbId && (g as any).manual) {
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/functions/v1/title', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') }, body: JSON.stringify({ kind: 'movie', imdbId: g.imdbId }) });
    const j = res.ok ? await res.json() : null;
    if (j?.title) return finishGroup(admin, user, g, j.title, basePos);
  }
  if (!r.id) {
    if (!(g as any).manual) await user.from('import_reviews').insert({ section: 'movies', payload: g, candidates: r.candidates ?? [] });
    return { key: g.key, status: 'review' };
  }
  const t = await fetchTitle(admin, r.id);
  return finishGroup(admin, user, g, t, basePos);
}

async function finishGroup(admin: any, user: any, g: Group, t: any, basePos: number) {
  const rows = g.rows.slice().sort((a, b) => String(a.watchedAt ?? '').localeCompare(String(b.watchedAt ?? '')));
  const watched = rows.filter((x) => x.rating && x.rating.toLowerCase() !== 'backlog' && x.watchedAt);
  const backlog = rows.filter((x) => !x.rating || x.rating.toLowerCase() === 'backlog');
  const fallback: Record<string, unknown> = {};
  const src = rows.find((x) => x.metascore !== null) ; if (t.metascore === null && src) fallback.metascore_fb = src.metascore;   // a stand-in until the source knows it (not "yours")
  const srcI = rows.find((x) => x.imdb !== null); if (t.imdb_rating === null && srcI) fallback.imdb_fb = srcI.imdb;
  const lastTier = watched.length ? TIER[(watched[watched.length - 1].rating ?? '').toLowerCase()] ?? null : null;
  void lastTier;
  const status = watched.length ? 'done' : 'backlog';
  const upNext = watched.length > 0 && backlog.length > 0;
  const { data: existing } = await user.from('library').select('id, overrides').eq('title_id', t.id).maybeSingle();
  let libId: string;
  if (existing) {
    libId = existing.id;
    await user.from('library').update({ status, ...(upNext ? { up_next: true } : {}), overrides: { ...fallback, ...(existing.overrides ?? {}) } }).eq('id', libId);
  } else {
    const ins = await user.from('library').insert({ title_id: t.id, section: 'movies', status, up_next: upNext, position: basePos + Math.min(...rows.map((x) => x.order)), overrides: fallback }).select('id').single();
    if (ins.error) throw ins.error;
    libId = ins.data.id;
  }
  if (watched.length) {
    const { data: have } = await user.from('logs').select('watched_at').eq('library_id', libId);
    const seen = new Set((have ?? []).map((h: any) => new Date(h.watched_at).toISOString()));
    const logs = watched.map((x, i) => {
      let score = x.score; if (score !== null && score > 5) score = score <= 10 ? score / 2 : null;
      return { library_id: libId, watched_at: new Date(x.watchedAt!).toISOString(), tier: (x.rating ?? '').toLowerCase() === 'dropped' ? null : TIER[(x.rating ?? '').toLowerCase()] ?? null, dropped: (x.rating ?? '').toLowerCase() === 'dropped', score: score === null ? null : Math.round(score * 4) / 4, rewatch: x.rewatch || i > 0 };
    }).filter((l) => !seen.has(l.watched_at));
    if (logs.length) { const e = await user.from('logs').insert(logs); if (e.error) throw e.error; }
  }
  const chats: { library_id: string; role: string; content: string }[] = [];
  rows.forEach((x) => { if (x.ask) { chats.push({ library_id: libId, role: 'user', content: x.ask }); if (x.answer) chats.push({ library_id: libId, role: 'model', content: x.answer }); } });
  if (chats.length) {
    const { count } = await user.from('chats').select('id', { count: 'exact', head: true }).eq('library_id', libId);
    if (!count) await user.from('chats').insert(chats);
  }
  return { key: g.key, status: 'ok', title: t.title };
}


// ---------------------------------------------------------------- TV shows
interface TvSeasonCell { n: number; value: string; date: string | null }
interface TvRow { myshows?: MsInfo; title: string; year: number | null; rating: string | null; score: number | null; finishAt: string | null; rewatch: boolean; seasons: TvSeasonCell[]; metascore: number | null; imdb: number | null; ask: string | null; answer: string | null; order: number }
interface TvGroup { key: string; kind: 'tv'; sourceId?: string; imdbId?: string | null; title: string; year: number | null; rows: TvRow[]; manual?: boolean }

async function omdbScores(imdbId: string | null) {
  const key = Deno.env.get('OMDB_API_KEY');
  if (!imdbId || !key) return { metascore: null as number | null, imdb: null as number | null };
  const o = await fetch(`https://www.omdbapi.com/?i=${imdbId}&apikey=${key}`);
  if (!o.ok) return { metascore: null, imdb: null };
  const j = await o.json(); const ms = num(j.Metascore);
  return { metascore: ms !== null ? Math.round(ms) : null, imdb: num(j.imdbRating) };
}

async function fetchTv(db: any, id: string) {
  const { data: cached } = await db.from('titles').select('*').eq('kind', 'tv').eq('source', 'tmdb').eq('source_id', id).maybeSingle();
  if (cached) return cached;
  const m = await tmdb('/tv/' + id, { language: 'en-US', append_to_response: 'credits,external_ids' });
  if (!m) throw new Error('TMDB show ' + id + ' not found');
  const imdbId = m.external_ids?.imdb_id || null;
  const sc = await omdbScores(imdbId);
  const seasons = (m.seasons ?? []).filter((x: any) => x.season_number > 0).map((x: any) => ({ n: x.season_number, name: x.name, air_date: x.air_date || null, episode_count: x.episode_count || 0 }));
  const row = {
    kind: 'tv', source: 'tmdb', source_id: String(m.id), imdb_id: imdbId, title: m.name,
    release_date: m.first_air_date || null, year: m.first_air_date ? Number(m.first_air_date.slice(0, 4)) : null, runtime: (m.episode_run_time ?? [])[0] || null,
    directors: (m.created_by ?? []).map((c: any) => c.name), genres: (m.genres ?? []).map((g: any) => g.name), overview: m.overview || null,
    poster_url: m.poster_path ? IMG + 'w342' + m.poster_path : null, backdrop_url: m.backdrop_path ? IMG + 'w1280' + m.backdrop_path : null,
    metascore: sc.metascore, imdb_rating: sc.imdb,
    data: { status: m.status, network: (m.networks ?? [])[0]?.name ?? null, seasons, number_of_episodes: m.number_of_episodes ?? null, last_air_date: m.last_air_date ?? null,
      next_episode: m.next_episode_to_air ? { season: m.next_episode_to_air.season_number, episode: m.next_episode_to_air.episode_number, air_date: m.next_episode_to_air.air_date } : null,
      cast: (m.credits?.cast ?? []).slice(0, 8).map((c: any) => ({ name: c.name, role: c.character })), countries: m.origin_country ?? [], language: m.original_language },
    fetched_at: new Date().toISOString()
  };
  const { data, error } = await db.from('titles').upsert(row, { onConflict: 'kind,source,source_id' }).select('*').single();
  if (error) throw error;
  return data;
}


/** Build a TV title from OMDb (IMDb data) when TMDB doesn't have the show: seasons and episodes included. */
async function tvFromOmdb(db: any, imdbId: string) {
  const key = Deno.env.get('OMDB_API_KEY'); if (!key) return null;
  const o = await fetch(`https://www.omdbapi.com/?i=${imdbId}&plot=full&apikey=${key}`);
  const j = o.ok ? await o.json() : null;
  if (!j || j.Response !== 'True') return null;
  const list = (v: unknown) => String(v ?? '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'N/A');
  const date = (v: unknown) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };
  const total = Number(j.totalSeasons) || 0;
  const seasons: { n: number; name: string; air_date: string | null; episode_count: number; episodes: any[] }[] = [];
  for (let n = 1; n <= Math.min(total, 40); n++) {
    const r = await fetch(`https://www.omdbapi.com/?i=${imdbId}&Season=${n}&apikey=${key}`);
    const sj = r.ok ? await r.json() : null;
    const eps = (sj?.Episodes ?? []).map((e: any) => ({ n: Number(e.Episode), name: e.Title, air_date: date(e.Released), runtime: null })).filter((e: any) => e.n > 0);
    if (eps.length) seasons.push({ n, name: 'Season ' + n, air_date: eps[0].air_date, episode_count: eps.length, episodes: eps });
  }
  if (!seasons.length) seasons.push({ n: 1, name: 'Season 1', air_date: date(j.Released), episode_count: 1, episodes: [{ n: 1, name: j.Title, air_date: date(j.Released), runtime: null }] });
  const years = String(j.Year ?? '');
  const running = /[–-]\s*$/.test(years);
  const ms = num(j.Metascore);
  const row = {
    kind: 'tv', source: 'imdb', source_id: imdbId, imdb_id: imdbId, title: j.Title,
    release_date: seasons[0].air_date ?? date(j.Released), year: num(years.slice(0, 4)), runtime: num(j.Runtime),
    directors: list(j.Writer).slice(0, 3), genres: list(j.Genre), overview: j.Plot && j.Plot !== 'N/A' ? j.Plot : null,
    poster_url: j.Poster && j.Poster !== 'N/A' ? j.Poster : null, backdrop_url: null,
    metascore: ms !== null ? Math.round(ms) : null, imdb_rating: num(j.imdbRating),
    data: { status: running ? 'Returning Series' : 'Ended', network: null, seasons: seasons.map(({ episodes, ...s }) => s), number_of_episodes: seasons.reduce((a, s) => a + s.episode_count, 0),
      last_air_date: seasons[seasons.length - 1].episodes.map((e) => e.air_date).filter(Boolean).pop() ?? null, next_episode: null,
      cast: list(j.Actors).map((n) => ({ name: n, role: '' })), countries: list(j.Country), language: (list(j.Language)[0] ?? '').slice(0, 2).toLowerCase() },
    fetched_at: new Date().toISOString()
  };
  const { data: t, error } = await db.from('titles').upsert(row, { onConflict: 'kind,source,source_id' }).select('*').single();
  if (error) throw error;
  for (const s of seasons) await db.from('title_seasons').upsert({ title_id: t.id, season: s.n, name: s.name, air_date: s.air_date, episodes: s.episodes, fetched_at: new Date().toISOString() }, { onConflict: 'title_id,season' });
  return t;
}

async function episodesOf(db: any, t: any): Promise<Map<number, number[]>> {
  const { data: have } = await db.from('title_seasons').select('season, episodes').eq('title_id', t.id);
  const map = new Map<number, number[]>((have ?? []).map((h: any) => [h.season, (h.episodes ?? []).map((e: any) => e.n)]));
  for (const s of t.data?.seasons ?? []) {
    if (map.has(s.n) || t.source !== 'tmdb') continue;
    const j = await tmdb('/tv/' + t.source_id + '/season/' + s.n, { language: 'en-US' });
    if (!j) continue;
    const episodes = (j.episodes ?? []).map((e: any) => ({ n: e.episode_number, name: e.name, air_date: e.air_date || null, runtime: e.runtime || null }));
    await db.from('title_seasons').upsert({ title_id: t.id, season: s.n, name: j.name ?? s.name, air_date: j.air_date || s.air_date, episodes, fetched_at: new Date().toISOString() }, { onConflict: 'title_id,season' });
    map.set(s.n, episodes.map((e: any) => e.n));
  }
  return map;
}

async function resolveTv(g: TvGroup): Promise<{ id?: string; candidates?: unknown[] }> {
  if (g.sourceId) return { id: g.sourceId };
  if (g.imdbId) { const f = await tmdb('/find/' + g.imdbId, { external_source: 'imdb_id' }); if (f?.tv_results?.[0]) return { id: String(f.tv_results[0].id) }; }
  const params: Record<string, string> = { query: g.title, include_adult: 'false', language: 'en-US' };
  if (g.year) params.first_air_date_year = String(g.year);
  let res = (await tmdb('/search/tv', params))?.results ?? [];
  if (!res.length && g.year) res = (await tmdb('/search/tv', { query: g.title, include_adult: 'false', language: 'en-US' }))?.results ?? [];
  const exact = res.filter((m: any) => norm(m.name) === norm(g.title) || norm(m.original_name ?? '') === norm(g.title));
  const sameYear = (m: any) => !g.year || String(m.first_air_date ?? '').startsWith(String(g.year));
  const strong = exact.filter(sameYear);
  if (strong.length === 1) return { id: String(strong[0].id) };
  if (strong.length === 0 && exact.length === 1 && res.length <= 3) return { id: String(exact[0].id) };
  return { candidates: res.slice(0, 4).map((m: any) => ({ sourceId: String(m.id), title: m.name, year: m.first_air_date ? Number(m.first_air_date.slice(0, 4)) : null, posterUrl: m.poster_path ? IMG + 'w185' + m.poster_path : null })) };
}

const isTier = (v: string | null | undefined) => !!v && !!TIER[v.toLowerCase()];
const kindOf = (v: string | null | undefined) => (v ?? '').toLowerCase();

async function importTvGroup(admin: any, user: any, g: TvGroup, basePos: number) {
  const r = await resolveTv(g);
  let t: any = null;
  if (!r.id && g.imdbId && g.manual) {
    const { data: have } = await admin.from('titles').select('*').eq('kind', 'tv').eq('source', 'imdb').eq('source_id', g.imdbId).maybeSingle();
    t = have ?? await tvFromOmdb(admin, g.imdbId);
  }
  if (!r.id && !t) { if (!g.manual) await user.from('import_reviews').insert({ section: 'tv', payload: g, candidates: r.candidates ?? [] }); return { key: g.key, status: 'review' }; }
  if (!t) t = await fetchTv(admin, r.id!);
  const eps = await episodesOf(admin, t);
  const allSeasons: number[] = (t.data?.seasons ?? []).map((x: any) => x.n);
  const ended = ['Ended', 'Canceled'].includes(t.data?.status);
  const rows = g.rows.slice().sort((a, b) => String(a.finishAt ?? '9999').localeCompare(String(b.finishAt ?? '9999')));

  const logs: any[] = [], ratings = new Map<number, { tier: string; score: null; rated_at: string }>(), marks = new Map<string, string>();
  let covered = 0, plan: number[] | null | undefined, status: 'done' | 'playing' | 'backlog' | 'dropped' = 'done', runStart: string | null = null, startedOn: string | null = null, rewPlan = false;
  const markSeason = (n: number, at: string) => (eps.get(n) ?? []).forEach((e) => marks.set(n + ':' + e, at));

  for (const row of rows) {
    const kind = kindOf(row.rating);
    if (kind === 'in progress') {
      const listed = row.seasons.map((c) => c.n).sort((a, b) => a - b);
      plan = listed.length ? listed : null;
      status = 'playing';
      const dates = row.seasons.map((c) => c.date).filter(Boolean).sort() as string[];
      runStart = dates[0] ? new Date(new Date(dates[0]).getTime() - 864e5).toISOString() : new Date().toISOString();
      startedOn = (dates[0] ?? new Date().toISOString()).slice(0, 10);
      row.seasons.filter((c) => isTier(c.value)).forEach((c) => {
        const at = c.date ?? row.finishAt ?? new Date().toISOString();
        markSeason(c.n, at);
        ratings.set(c.n, { tier: c.value.toLowerCase() === 'dropped' ? null as unknown as string : TIER[c.value.toLowerCase()], score: null, rated_at: at.slice(0, 10) });
      });
      rewPlan = row.rewatch;
      continue;
    }
    if (kind === 'backlog' || !kind) {
      if (status !== 'playing') {
        const listed = row.seasons.map((c) => c.n).sort((a, b) => a - b);
        plan = listed.length ? listed : null; status = 'backlog'; runStart = new Date().toISOString(); rewPlan = row.rewatch;
      }
      continue;
    }
    if (!isTier(row.rating)) continue;
    // seasons this entry covers (fixing the two known quirks: a dated "Backlog" cell, or no seasons at all)
    let cells = row.seasons.filter((c) => isTier(c.value));
    if (!cells.length) cells = row.seasons.filter((c) => c.date).map((c) => ({ ...c, value: row.rating! }));
    if (!cells.length) { const n = covered + 1; if (allSeasons.includes(n)) cells = [{ n, value: row.rating!, date: row.finishAt }]; }
    if (!cells.length) continue;
    const list = cells.map((c) => c.n).sort((a, b) => a - b);
    const at = row.finishAt ?? cells.map((c) => c.date).filter(Boolean).sort().pop() ?? new Date().toISOString();
    const full = ended && allSeasons.length > 0 && allSeasons.every((n) => list.includes(n));
    logs.push({ scope: full ? 'show' : list.length === 1 ? 'season' : 'seasons', season_from: full ? null : list[0], season_to: full ? null : list[list.length - 1], seasons: full ? null : list,
      watched_at: new Date(at).toISOString(), tier: row.rating!.toLowerCase() === 'dropped' ? null : TIER[row.rating!.toLowerCase()], dropped: row.rating!.toLowerCase() === 'dropped', score: row.score === null ? null : Math.min(5, Math.max(0, row.score)), rewatch: row.rewatch });
    cells.forEach((c) => { const d = c.date ?? at; markSeason(c.n, d); { const tv = TIER[c.value.toLowerCase()] ?? TIER[row.rating!.toLowerCase()]; ratings.set(c.n, { tier: tv === 'dropped' ? null as unknown as string : tv, score: null, rated_at: d.slice(0, 10) }); } });
    covered = Math.max(covered, ...list);
    if (status === 'done') plan = undefined;
  }
  if (!logs.length && status === 'done') { status = 'backlog'; runStart = new Date().toISOString(); }
  if (status === 'done' && logs.length && logs[logs.length - 1].dropped) status = 'dropped';

  const fallback: Record<string, unknown> = {};
  const ms = rows.find((x) => x.metascore !== null); if (t.metascore === null && ms) fallback.metascore_fb = ms.metascore;
  const im = rows.find((x) => x.imdb !== null); if (t.imdb_rating === null && im) fallback.imdb_fb = im.imdb;
  const planPatch = plan === undefined ? {} : { plan_seasons: plan, plan_from: plan ? plan[0] : null, plan_to: plan ? plan[plan.length - 1] : null };
  const { data: existing } = await user.from('library').select('id').eq('title_id', t.id).maybeSingle();
  let libId: string;
  const base = { status, ...planPatch, run_started_at: runStart, started_on: startedOn, rewatch: status !== 'done' && rewPlan, overrides: fallback };
  if (existing) { libId = existing.id; await user.from('library').update(base).eq('id', libId); }
  else {
    const ins = await user.from('library').insert({ title_id: t.id, section: 'tv', position: basePos + Math.min(...rows.map((x) => x.order)), ...base }).select('id').single();
    if (ins.error) throw ins.error; libId = ins.data.id;
  }
  if (logs.length) {
    const { data: have } = await user.from('logs').select('watched_at').eq('library_id', libId);
    const seen = new Set((have ?? []).map((h: any) => new Date(h.watched_at).toISOString()));
    const fresh = logs.filter((l) => !seen.has(l.watched_at)).map((l) => ({ ...l, library_id: libId }));
    if (fresh.length) { const e = await user.from('logs').insert(fresh); if (e.error) throw e.error; }
  }
  const markRows = [...marks.entries()].map(([k, at]) => { const [s, e] = k.split(':').map(Number); return { library_id: libId, season: s, episode: e, watched_at: new Date(at).toISOString() }; });
  for (let i = 0; i < markRows.length; i += 500) { const e = await user.from('episode_marks').upsert(markRows.slice(i, i + 500), { onConflict: 'library_id,season,episode' }); if (e.error) throw e.error; }
  const rateRows = [...ratings.entries()].map(([n, v]) => ({ library_id: libId, season: n, tier: v.tier, rated_at: v.rated_at }));
  if (rateRows.length) { const e = await user.from('season_ratings').upsert(rateRows, { onConflict: 'library_id,season,run_key' }); if (e.error) throw e.error; }
  const chats: any[] = [];
  rows.forEach((x) => { if (x.ask) { chats.push({ library_id: libId, role: 'user', content: x.ask }); if (x.answer) chats.push({ library_id: libId, role: 'model', content: x.answer }); } });
  if (chats.length) { const { count } = await user.from('chats').select('id', { count: 'exact', head: true }).eq('library_id', libId); if (!count) await user.from('chats').insert(chats); }
  return { key: g.key, status: 'ok', title: t.title };
}


// ---------------------------------------------------------------- MyShows (a public profile, by nickname)
// The admin loads a friend's shows ('myshows' action), picks the unclear ones, and stores them for the friend's email
// ('pending'). When the friend opens Queued they're claimed and imported here, one show per row — quietly:
// dates are the episodes' air dates (never later than 3 days ago), so nothing reaches the feed or Telegram.
interface MsInfo { id: number; sourceId: string; status: 'finished' | 'watching' | 'cancelled' | 'later'; rating: number; watched: number; total: number }
const MS_TIER: Record<number, string> = { 5: 'ten', 4: 'awesome', 3: 'fine', 2: 'filth', 1: 'filth' };
const normU = (s: string) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function msRpc(method: string, params: Record<string, unknown>) {
  const r = await fetch('https://api.myshows.me/v2/rpc/', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8', 'user-agent': 'Mozilla/5.0 (Queued)' },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Error('MyShows: ' + (j?.error?.data ?? j?.error?.message ?? r.status));
  return j.result;
}

const tvHit = (m: any) => ({ sourceId: String(m.id), title: m.name, year: m.first_air_date ? Number(String(m.first_air_date).slice(0, 4)) : null, posterUrl: m.poster_path ? IMG + 'w185' + m.poster_path : null });

/** One search round: an exact-name match of that year, a single exact match, or a single show of that year. */
export async function msSearch(q: string, year: number | null, language: string): Promise<{ hit?: any; res: any[] }> {
  if (!q) return { res: [] };
  const p: Record<string, string> = { query: q, include_adult: 'false', language };
  let res: any[] = year ? (await tmdb('/search/tv', { ...p, first_air_date_year: String(year) }))?.results ?? [] : [];
  if (!res.length) res = (await tmdb('/search/tv', p))?.results ?? [];
  const n = normU(q);
  const sameYear = (m: any) => !year || String(m.first_air_date ?? '').startsWith(String(year));
  const exact = res.filter((m: any) => normU(m.name) === n || normU(m.original_name ?? '') === n);
  const strong = exact.filter(sameYear);
  if (strong.length === 1) return { hit: strong[0], res };
  if (strong.length === 0 && exact.length === 1 && res.length <= 3) return { hit: exact[0], res };
  if (strong.length === 0 && year) { const y = res.filter(sameYear); if (y.length === 1 && res.length === 1) return { hit: y[0], res }; }
  return { res };
}

/** Find a MyShows show on TMDB: English search → its IMDb id (from MyShows) → Russian search. */
export async function msResolve(show: any): Promise<{ match?: any; candidates: any[] }> {
  const orig = String(show.titleOriginal || show.title || '').trim(), ru = String(show.title || '').trim(), year = Number(show.year) || null;
  const en = await msSearch(orig, year, 'en-US');
  if (en.hit) return { match: tvHit(en.hit), candidates: [] };
  try {
    const info = await msRpc('shows.GetById', { showId: show.id, withEpisodes: false });
    if (info?.imdbId) {
      const f = await tmdb('/find/tt' + String(info.imdbId).padStart(7, '0'), { external_source: 'imdb_id', language: 'en-US' });
      if (f?.tv_results?.length === 1) return { match: tvHit(f.tv_results[0]), candidates: [] };
    }
  } catch { /* no IMDb id: go on */ }
  const rus = ru && ru !== orig ? await msSearch(ru, year, 'ru-RU') : orig !== '' && /\p{Script=Cyrillic}/u.test(orig) ? await msSearch(orig, year, 'ru-RU') : { res: [] as any[] };
  if (rus.hit) return { match: tvHit(rus.hit), candidates: [] };
  const seen = new Set<string>(), candidates: any[] = [];
  for (const m of [...en.res, ...rus.res]) { if (seen.has(String(m.id))) continue; seen.add(String(m.id)); candidates.push(tvHit(m)); if (candidates.length === 4) break; }
  return { candidates };
}

async function msPreview(login: string) {
  const shows: any[] = await msRpc('profile.Shows', { login });
  const out: any[] = new Array(shows.length);
  let next = 0;
  const work = async () => {
    while (next < shows.length) {
      const i = next++, s = shows[i];
      let r: { match?: any; candidates: any[] } = { candidates: [] };
      try { r = await msResolve(s.show); } catch { /* shown as not found */ }
      out[i] = { id: s.show.id, title: String(s.show.title ?? '').trim(), original: String(s.show.titleOriginal || s.show.title || '').trim(), year: s.show.year ?? null,
        image: s.show.image ?? null, status: s.watchStatus, rating: Number(s.rating) || 0, watched: Number(s.watchedEpisodes) || 0, total: Number(s.totalEpisodes) || 0,
        match: r.match ?? null, candidates: r.candidates };
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  return out;
}

/** Aired episodes in order (season 1 first), up to `limit`, fetching seasons from TMDB only as far as needed. */
export async function airedEpisodes(db: any, t: any, limit: number): Promise<{ s: number; e: number; at: string | null }[]> {
  const { data: have } = await db.from('title_seasons').select('season, air_date, episodes').eq('title_id', t.id);
  const cache = new Map<number, any>((have ?? []).map((h: any) => [h.season, h]));
  const today = new Date().toISOString().slice(0, 10);
  const nums: number[] = (t.data?.seasons ?? []).map((x: any) => x.n).filter((n: number) => n > 0).sort((a: number, b: number) => a - b);
  const out: { s: number; e: number; at: string | null }[] = [];
  for (const n of nums) {
    if (out.length >= limit) break;
    let row = cache.get(n);
    if ((!row || !(row.episodes ?? []).length) && t.source === 'tmdb') {
      const j = await tmdb('/tv/' + t.source_id + '/season/' + n, { language: 'en-US' });
      if (j) {
        const episodes = (j.episodes ?? []).map((e: any) => ({ n: e.episode_number, name: e.name, air_date: e.air_date || null, runtime: e.runtime || null }));
        const meta = (t.data?.seasons ?? []).find((x: any) => x.n === n);
        row = { season: n, air_date: j.air_date || meta?.air_date || null, episodes };
        await db.from('title_seasons').upsert({ title_id: t.id, season: n, name: j.name ?? meta?.name ?? 'Season ' + n, air_date: row.air_date, episodes, fetched_at: new Date().toISOString() }, { onConflict: 'title_id,season' });
      }
    }
    if (!row) continue;
    const seasonOut = !!row.air_date && row.air_date <= today;
    for (const e of (row.episodes ?? []).slice().sort((a: any, b: any) => a.n - b.n)) {
      if (e.air_date ? e.air_date > today : !seasonOut) continue;
      out.push({ s: n, e: e.n, at: e.air_date ?? row.air_date ?? null });
    }
  }
  // an episode without a date takes the one before it
  let last: string | null = null;
  for (const x of out) { if (x.at) last = x.at; else x.at = last; }
  return out;
}

/** Air date → a timestamp no later than 3 days ago (so the feed never takes it for something new). */
export const quietAt = (d: string | null | undefined) => {
  const cap = Date.now() - 3 * 864e5;
  const t = d ? Date.parse(d.length === 10 ? d + 'T12:00:00Z' : d) : NaN;
  return new Date(Number.isFinite(t) ? Math.min(t, cap) : cap).toISOString();
};

export function msPlan(ms: MsInfo) {
  const status: 'done' | 'dropped' | 'playing' | 'backlog' = ms.status === 'finished' ? 'done' : ms.status === 'cancelled' ? 'dropped' : ms.status === 'watching' && ms.watched > 0 ? 'playing' : 'backlog';
  const want = status === 'done' ? Infinity : status === 'backlog' ? 0 : Math.max(0, ms.watched);
  const rating = ms.rating >= 1 && ms.rating <= 5 ? Math.round(ms.rating) : 0;
  return { status, want, tier: rating ? MS_TIER[rating] : null, score: rating || null };
}

export async function importMyShowsGroup(admin: any, user: any, g: TvGroup, basePos: number) {
  const row = g.rows[0], ms = row.myshows!;
  const t = await fetchTv(admin, ms.sourceId);
  // already in the friend's library → left as it is
  const { data: existing } = await user.from('library').select('id').eq('title_id', t.id).maybeSingle();
  if (existing) return { key: g.key, status: 'ok', title: t.title, skipped: true };
  const plan = msPlan(ms);
  const eps = plan.want > 0 ? await airedEpisodes(admin, t, plan.want) : [];
  const seen = Number.isFinite(plan.want) ? eps.slice(0, plan.want) : eps;
  const firstAt = seen.length ? quietAt(seen[0].at) : null, lastAt = seen.length ? quietAt(seen[seen.length - 1].at) : null;
  const fallbackAt = quietAt(t.data?.last_air_date ?? t.release_date ?? null);
  const base: Record<string, unknown> = { title_id: t.id, section: 'tv', position: basePos + (row.order ?? 0), status: plan.status, tier: plan.tier, score: plan.score, rewatch: false };
  if (plan.status === 'playing') { const start = firstAt ?? fallbackAt; base.run_started_at = new Date(Date.parse(start) - 864e5).toISOString(); base.started_on = start.slice(0, 10); }
  if (plan.status === 'backlog') base.run_started_at = new Date().toISOString();
  const ins = await user.from('library').insert(base).select('id').single();
  if (ins.error) throw ins.error;
  const libId = ins.data.id;

  if (plan.status === 'done' || plan.status === 'dropped') {
    const list = [...new Set(seen.map((x) => x.s))].sort((a, b) => a - b);
    const all: number[] = (t.data?.seasons ?? []).map((x: any) => x.n).filter((n: number) => n > 0);
    const ended = ['Ended', 'Canceled'].includes(t.data?.status);
    const full = !list.length || (ended && all.length > 0 && all.every((n) => list.includes(n)));
    const log = { library_id: libId, scope: full ? 'show' : list.length === 1 ? 'season' : 'seasons', season_from: full ? null : list[0], season_to: full ? null : list[list.length - 1], seasons: full ? null : list,
      watched_at: lastAt ?? fallbackAt, tier: plan.status === 'done' ? plan.tier : null, score: plan.status === 'done' ? plan.score : null, dropped: plan.status === 'dropped', rewatch: false };
    const e = await user.from('logs').insert(log); if (e.error) throw e.error;
  }
  const markRows = seen.map((x) => ({ library_id: libId, season: x.s, episode: x.e, watched_at: quietAt(x.at) }));
  for (let i = 0; i < markRows.length; i += 500) { const e = await user.from('episode_marks').upsert(markRows.slice(i, i + 500), { onConflict: 'library_id,season,episode' }); if (e.error) throw e.error; }
  return { key: g.key, status: 'ok', title: t.title };
}


// ---------------------------------------------------------------- games (Console Games / Steam Games sheets)
interface GameRow { email: string; title: string; year: number | null; type: 'game' | 'dlc'; platform: string; rating: string | null; score: number | null; finishAt: string | null; coop: boolean; replay: boolean; progress: number | null; metascore: number | null; ask: string | null; answer: string | null; order: number }
interface GameGroup { key: string; kind: 'game'; sourceId?: string; title: string; year: number | null; type: 'game' | 'dlc'; rows: GameRow[]; manual?: boolean }

const IGDB_IMG = (id: string, size: string) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`;
const GAME_TYPES = '(0,1,2,4,8,9,10,11)';
const TYPE_NAME: Record<number, string> = { 0: 'game', 1: 'dlc', 2: 'expansion', 4: 'standalone', 8: 'remake', 9: 'remaster', 10: 'expanded', 11: 'port' };
async function igdbToken(db: any): Promise<string> {
  const { data } = await db.from('app_cache').select('value, expires_at').eq('key', 'igdb_token').maybeSingle();
  if (data && data.expires_at && new Date(data.expires_at).getTime() > Date.now() + 3600e3) return data.value.token;
  const r = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${Deno.env.get('IGDB_CLIENT_ID')}&client_secret=${Deno.env.get('IGDB_CLIENT_SECRET')}&grant_type=client_credentials`, { method: 'POST' });
  if (!r.ok) throw new Error('Twitch token ' + r.status);
  const j = await r.json();
  await db.from('app_cache').upsert({ key: 'igdb_token', value: { token: j.access_token }, expires_at: new Date(Date.now() + (j.expires_in ?? 3600) * 1000).toISOString() });
  return j.access_token;
}
async function igdb(db: any, endpoint: string, body: string): Promise<any[]> {
  const token = await igdbToken(db);
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch('https://api.igdb.com/v4/' + endpoint, { method: 'POST', headers: { 'Client-ID': Deno.env.get('IGDB_CLIENT_ID') ?? '', Authorization: 'Bearer ' + token, Accept: 'application/json' }, body });
    if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 400)); continue; }   // IGDB allows ~4 requests a second
    if (!r.ok) throw new Error('IGDB ' + endpoint + ' ' + r.status);
    return await r.json();
  }
  throw new Error('IGDB busy');
}
const isoDay = (unix?: number | null) => (unix ? new Date(unix * 1000).toISOString().slice(0, 10) : null);

async function resolveGame(db: any, g: GameGroup): Promise<{ id?: string; candidates?: unknown[] }> {
  if (g.sourceId) return { id: g.sourceId };
  const q = g.title.replace(/"/g, '');
  const res = await igdb(db, 'games', `search "${q}"; fields name,first_release_date,game_type,cover.image_id,parent_game.name; where game_type = ${GAME_TYPES}; limit 15;`);
  const yr = (x: any) => (x.first_release_date ? new Date(x.first_release_date * 1000).getUTCFullYear() : null);
  const wantDlc = g.type === 'dlc';
  const exact = res.filter((x) => norm(x.name) === norm(g.title));
  const typed = exact.filter((x) => (wantDlc ? [1, 2, 4].includes(x.game_type) : ![1, 2].includes(x.game_type)));
  const pool = typed.length ? typed : exact;
  const byYear = pool.filter((x) => !g.year || !yr(x) || Math.abs((yr(x) as number) - g.year) <= 1);
  if (byYear.length === 1) return { id: String(byYear[0].id) };
  if (byYear.length > 1) { const main = byYear.find((x) => x.game_type === 0); if (main && !wantDlc) return { id: String(main.id) }; }
  return { candidates: res.slice(0, 5).map((x) => ({ sourceId: String(x.id), title: x.name + (x.parent_game?.name ? ' — ' + x.parent_game.name : ''), year: yr(x), posterUrl: x.cover?.image_id ? IGDB_IMG(x.cover.image_id, 'cover_small') : null })) };
}

/** IGDB-only details (fast). Time to beat, Metacritic and backgrounds are filled later by the games function ("enrich"). */
async function gameTitle(db: any, id: string, sheetMetascore: number | null) {
  const { data: cached } = await db.from('titles').select('*').eq('kind', 'game').eq('source', 'igdb').eq('source_id', id).maybeSingle();
  if (cached) return cached;
  const [g] = await igdb(db, 'games', `fields name,slug,summary,first_release_date,game_type,cover.image_id,artworks.image_id,screenshots.image_id,genres.name,themes.name,
    platforms.id,platforms.name,platforms.slug,platforms.abbreviation,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,
    aggregated_rating,parent_game.id,parent_game.name,dlcs.id,dlcs.name,dlcs.cover.image_id,dlcs.first_release_date,
    expansions.id,expansions.name,expansions.cover.image_id,expansions.first_release_date,standalone_expansions.id,standalone_expansions.name,
    game_modes.name,franchises.name,collections.name; where id = ${Number(id)};`);
  if (!g) throw new Error('IGDB game ' + id + ' not found');
  const [ttb] = await igdb(db, 'game_time_to_beats', `fields hastily,normally,completely; where game_id = ${g.id};`).catch(() => [null]);
  const companies = g.involved_companies ?? [];
  const extras = (list: any[] | undefined, kind: string) => (list ?? []).map((x) => ({ id: String(x.id), name: x.name, kind, cover: x.cover?.image_id ? IGDB_IMG(x.cover.image_id, 'cover_small') : null, release_date: isoDay(x.first_release_date) }));
  const h = (sec?: number) => (sec ? Math.round(sec / 360) / 10 : null);
  const row = {
    kind: 'game', source: 'igdb', source_id: String(g.id), imdb_id: null, title: g.name,
    release_date: isoDay(g.first_release_date), year: g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null, runtime: null,
    directors: companies.filter((c: any) => c.developer).map((c: any) => c.company?.name).filter(Boolean),
    genres: (g.genres ?? []).map((x: any) => x.name), overview: g.summary || null,
    poster_url: g.cover?.image_id ? IGDB_IMG(g.cover.image_id, 'cover_big') : null,
    backdrop_url: g.artworks?.[0]?.image_id ? IGDB_IMG(g.artworks[0].image_id, '1080p') : g.screenshots?.[0]?.image_id ? IGDB_IMG(g.screenshots[0].image_id, '1080p') : null,
    metascore: sheetMetascore, imdb_rating: null,
    data: {
      type: TYPE_NAME[g.game_type] ?? 'game', slug: g.slug,
      parent: g.parent_game ? { id: String(g.parent_game.id), name: g.parent_game.name } : null,
      dlcs: [...extras(g.dlcs, 'dlc'), ...extras(g.expansions, 'expansion'), ...extras(g.standalone_expansions, 'standalone')],
      platforms: (g.platforms ?? []).map((p: any) => ({ id: p.id, name: p.name, slug: p.slug, abbr: p.abbreviation ?? null })),
      developers: companies.filter((c: any) => c.developer).map((c: any) => c.company?.name).filter(Boolean),
      publishers: companies.filter((c: any) => c.publisher).map((c: any) => c.company?.name).filter(Boolean),
      modes: (g.game_modes ?? []).map((x: any) => x.name), themes: (g.themes ?? []).map((x: any) => x.name),
      franchise: g.franchises?.[0]?.name ?? g.collections?.[0]?.name ?? null,
      critics: typeof g.aggregated_rating === 'number' ? Math.round(g.aggregated_rating) : null,
      ttb: ttb ? { quick: h(ttb.hastily), main: h(ttb.normally), full: h(ttb.completely), source: 'igdb' } : null,
      needs_enrich: true   // the games function fills HLTB / Metacritic / RAWG later
    },
    fetched_at: new Date(0).toISOString()   // "old" on purpose → refreshed (with HLTB etc.) the first time it's opened
  };
  const { data, error } = await db.from('titles').upsert(row, { onConflict: 'kind,source,source_id' }).select('*').single();
  if (error) throw error;
  return data;
}

// default retro list (same as the app; the user can change it in Settings later and games move)
const RETRO = ['ps1', 'n64', 'saturn', 'snes', 'nes', 'genesis', 'master-system', 'game-gear', 'sega-cd', 'sega-32x', 'gb', 'gbc', 'virtual-boy', 'atari-2600', 'atari-7800', 'atari-jaguar', 'atari-lynx', 'neo-geo', 'turbografx', '3do', 'arcade', 'amiga', 'c64', 'msx', 'zx-spectrum', 'dos'];
const PC_KEYS = ['pc', 'steam-deck', 'psvr2-pc', 'dos'];
const sectionOf = (k: string) => (PC_KEYS.includes(k) ? 'pc' : RETRO.includes(k) ? 'retro' : 'console');

async function importGameGroup(admin: any, user: any, g: GameGroup, basePos: number) {
  const r = await resolveGame(admin, g);
  if (!r.id) { if (!g.manual) await user.from('import_reviews').insert({ section: 'games', payload: g, candidates: r.candidates ?? [] }); return { key: g.key, status: 'review' }; }
  const ms = g.rows.find((x) => x.metascore !== null)?.metascore ?? null;
  const t = await gameTitle(admin, r.id, ms);
  const rows = g.rows.slice().sort((a, b) => String(a.finishAt ?? '9999').localeCompare(String(b.finishAt ?? '9999')));
  const finished = rows.filter((x) => x.rating && TIER[x.rating.toLowerCase()] !== undefined);
  const playing = rows.find((x) => (x.rating ?? '').toLowerCase() === 'in progress');
  const planned = rows.find((x) => (x.rating ?? '').toLowerCase() === 'backlog');
  const logs = finished.map((x, i) => ({
    watched_at: new Date(x.finishAt ?? Date.now()).toISOString(), tier: TIER[x.rating!.toLowerCase()] === 'dropped' ? null : TIER[x.rating!.toLowerCase()],
    dropped: TIER[x.rating!.toLowerCase()] === 'dropped', score: x.score === null ? null : Math.min(5, Math.max(0, x.score)),
    rewatch: x.replay || i > 0, platform: x.platform, coop: x.coop
  }));
  // where the game lives now: playing > planned (a replay if you've finished it before) > finished
  const now = playing ?? planned ?? finished[finished.length - 1] ?? rows[0];
  const status = playing ? 'playing' : planned ? 'backlog' : 'done';
  const base = {
    status, platform: now.platform, coop: now.coop, section: sectionOf(now.platform),
    rewatch: status === 'backlog' && finished.length > 0, progress: playing?.progress ?? null,
    run_started_at: status === 'done' ? null : new Date().toISOString(), started_on: playing ? new Date().toISOString().slice(0, 10) : null
  };
  const { data: existing } = await user.from('library').select('id').eq('title_id', t.id).maybeSingle();
  let libId: string;
  if (existing) { libId = existing.id; await user.from('library').update(base).eq('id', libId); }
  else {
    const ins = await user.from('library').insert({ title_id: t.id, position: basePos + Math.min(...rows.map((x) => x.order)), ...base }).select('id').single();
    if (ins.error) throw ins.error; libId = ins.data.id;
  }
  if (logs.length) {
    const { data: have } = await user.from('logs').select('watched_at').eq('library_id', libId);
    const seen = new Set((have ?? []).map((h: any) => new Date(h.watched_at).toISOString()));
    const fresh = logs.filter((l) => !seen.has(l.watched_at)).map((l) => ({ ...l, library_id: libId, scope: 'item' }));
    if (fresh.length) { const e = await user.from('logs').insert(fresh); if (e.error) throw e.error; }
  }
  const chats: any[] = [];
  rows.forEach((x) => { if (x.ask) { chats.push({ library_id: libId, role: 'user', content: x.ask }); if (x.answer) chats.push({ library_id: libId, role: 'model', content: x.answer }); } });
  if (chats.length) { const { count } = await user.from('chats').select('id', { count: 'exact', head: true }).eq('library_id', libId); if (!count) await user.from('chats').insert(chats); }
  return { key: g.key, status: 'ok', title: t.title };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const url = Deno.env.get('SUPABASE_URL')!;
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: who } = await user.auth.getUser();
    if (!who?.user) return Response.json({ error: 'Not signed in' }, { status: 401, headers: CORS });
    const uid = who.user.id, email = (who.user.email ?? '').toLowerCase();
    const body = await req.json();

    if (body.action === 'pending') {
      const adminEmail = (Deno.env.get('ADMIN_EMAIL') ?? '').toLowerCase();
      if (adminEmail && adminEmail !== email) return Response.json({ error: 'Only the admin can store rows for other people' }, { status: 403, headers: CORS });
      const section = body.section === 'tv' ? 'tv' : body.section === 'games' ? 'games' : 'movies';
      const rows = (body.rows ?? []).filter((r: any) => r.email && r.email.toLowerCase() !== email).map((r: any) => ({ email: r.email.toLowerCase(), section, payload: r, created_by: uid }));
      for (let i = 0; i < rows.length; i += 200) { const e = await admin.from('pending_imports').insert(rows.slice(i, i + 200)); if (e.error) throw e.error; }
      return Response.json({ stored: rows.length }, { headers: CORS });
    }
    if (body.action === 'myshows') {
      const adminEmail = (Deno.env.get('ADMIN_EMAIL') ?? '').toLowerCase();
      if (adminEmail && adminEmail !== email) return Response.json({ error: 'Only the admin can load MyShows profiles' }, { status: 403, headers: CORS });
      const login = String(body.login ?? '').trim();
      if (!login) return Response.json({ error: 'No nickname' }, { status: 400, headers: CORS });
      return Response.json({ shows: await msPreview(login) }, { headers: CORS });
    }
    if (body.action === 'claim') {
      const { data } = await admin.from('pending_imports').select('id, payload, section, created_by').eq('email', email);
      // whoever uploaded your AppSheet rows is suggested as a friend (you decide; nothing is added automatically)
      const from = [...new Set((data ?? []).map((d: any) => d.created_by).filter((x: string | null) => x && x !== uid))];
      if (from.length) await admin.from('friend_suggestions').upsert(from.map((f) => ({ user_id: uid, from_user: f })), { onConflict: 'user_id,from_user', ignoreDuplicates: true });
      const ids = (data ?? []).map((d: any) => d.id);
      // rows are NOT deleted here any more — the app confirms with "ack" once they're really imported,
      // so an interrupted import (app closed, no network) simply continues next time
      return Response.json({ ids, rows: (data ?? []).filter((d: any) => d.section === 'movies').map((d: any) => d.payload), gameRows: (data ?? []).filter((d: any) => d.section === 'games').map((d: any) => d.payload), tvRows: (data ?? []).filter((d: any) => d.section === 'tv').map((d: any) => d.payload) }, { headers: CORS });
    }
    if (body.action === 'ack') {
      const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
      if (ids.length) await admin.from('pending_imports').delete().in('id', ids).eq('email', email);
      return Response.json({ ok: true }, { headers: CORS });
    }
    if (body.action === 'games') {
      const { data: maxRow } = await user.from('library').select('position').in('section', ['console', 'pc', 'retro']).order('position', { ascending: false }).limit(1).maybeSingle();
      const basePos = (maxRow?.position ?? 0) + 1;
      const results = [];
      for (const g of (body.groups ?? []) as GameGroup[]) {
        try { results.push(await importGameGroup(admin, user, g, basePos)); }
        catch (e) { results.push({ key: g.key, status: 'error', message: String(e) }); }
      }
      return Response.json({ results }, { headers: CORS });
    }
    if (body.action === 'tv') {
      const { data: maxRow } = await user.from('library').select('position').eq('section', 'tv').order('position', { ascending: false }).limit(1).maybeSingle();
      const basePos = (maxRow?.position ?? 0) + 1;
      const results = [];
      for (const g of (body.groups ?? []) as TvGroup[]) {
        try { results.push(g.rows?.[0]?.myshows ? await importMyShowsGroup(admin, user, g, basePos) : await importTvGroup(admin, user, g, basePos)); }
        catch (e) { results.push({ key: g.key, status: 'error', message: String(e) }); }
      }
      return Response.json({ results }, { headers: CORS });
    }
    if (body.action === 'movies') {
      const { data: maxRow } = await user.from('library').select('position').order('position', { ascending: false }).limit(1).maybeSingle();
      const basePos = (maxRow?.position ?? 0) + 1;
      const results = [];
      for (const g of (body.groups ?? []) as Group[]) {
        try { results.push(await importGroup(admin, user, uid, g, basePos)); }
        catch (e) { results.push({ key: g.key, status: 'error', message: String(e) }); }
      }
      return Response.json({ results }, { headers: CORS });
    }
    return Response.json({ error: 'Unknown action' }, { status: 400, headers: CORS });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500, headers: CORS });
  }
});
