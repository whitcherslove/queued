// Queued · title — fetch full details (TMDB + OMDb), cache them in public.titles
// Secrets: TMDB_API_KEY, OMDB_API_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const IMG = 'https://image.tmdb.org/t/p/';
const FRESH_DAYS = 7;

function tmdbFetch(path: string, params: Record<string, string> = {}) {
  const key = Deno.env.get('TMDB_API_KEY') ?? '';
  const url = new URL('https://api.themoviedb.org/3' + path);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; else url.searchParams.set('api_key', key);
  return fetch(url, { headers });
}

function num(v: unknown): number | null {
  const n = parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
}


async function omdbScores(imdbId: string | null) {
  const key = Deno.env.get('OMDB_API_KEY');
  if (!imdbId || !key) return { metascore: null as number | null, imdb: null as number | null };
  const o = await fetch(`https://www.omdbapi.com/?i=${imdbId}&apikey=${key}`);
  if (!o.ok) return { metascore: null, imdb: null };
  const j = await o.json();
  const ms = num(j.Metascore);
  return { metascore: ms !== null ? Math.round(ms) : null, imdb: num(j.imdbRating) };
}

/** Fetch a TV show from TMDB (+ OMDb scores) and upsert it into titles. */
async function fetchTv(db: any, id: string) {
  const r = await tmdbFetch('/tv/' + id, { language: 'en-US', append_to_response: 'credits,external_ids' });
  if (!r.ok) throw new Error('TMDB ' + r.status);
  const m = await r.json();
  const imdbId = m.external_ids?.imdb_id || null;
  const sc = await omdbScores(imdbId);
  const seasons = (m.seasons ?? []).filter((x: any) => x.season_number > 0)
    .map((x: any) => ({ n: x.season_number, name: x.name, air_date: x.air_date || null, episode_count: x.episode_count || 0 }));
  // Metascore: Metacritic first (it's the source — OMDb repeats it late), OMDb's only when Metacritic has none
  const today = new Date().toISOString().slice(0, 10);
  const lastAired = Math.max(0, ...seasons.filter((x: any) => x.air_date && x.air_date <= today).map((x: any) => x.n)) || null;
  const mcTv = await metacritic(db, 'tv', m.name, m.first_air_date ? Number(m.first_air_date.slice(0, 4)) : null, lastAired).catch(() => null);
  if (mcTv?.score != null) sc.metascore = mcTv.score;
  // a source that fails or has nothing this time never wipes a score found before
  const { data: prev } = await db.from('titles').select('metascore, imdb_rating, data').eq('kind', 'tv').eq('source', 'tmdb').eq('source_id', String(m.id)).maybeSingle();
  if (sc.metascore == null && prev?.metascore != null) sc.metascore = prev.metascore;
  if (sc.imdb == null && prev?.imdb_rating != null) sc.imdb = prev.imdb_rating;
  lastNotes = { metacritic: mcTv?.score != null ? null : mcNote || null, imdb: sc.imdb == null ? (imdbId ? 'IMDb (OMDb) has no rating yet' : 'No IMDb id on TMDB yet') : null };
  const row = {
    kind: 'tv', source: 'tmdb', source_id: String(m.id), imdb_id: imdbId, title: m.name,
    release_date: m.first_air_date || null, year: m.first_air_date ? Number(m.first_air_date.slice(0, 4)) : null,
    runtime: (m.episode_run_time ?? [])[0] || null,
    directors: (m.created_by ?? []).map((c: any) => c.name), genres: (m.genres ?? []).map((g: any) => g.name),
    overview: m.overview || null, poster_url: m.poster_path ? IMG + 'w342' + m.poster_path : null, backdrop_url: m.backdrop_path ? IMG + 'w1280' + m.backdrop_path : null,
    metascore: sc.metascore, imdb_rating: sc.imdb,
    data: {
      mc_url: mcTv?.url ?? prev?.data?.mc_url ?? null,
      status: m.status, network: (m.networks ?? [])[0]?.name ?? null, seasons, number_of_episodes: m.number_of_episodes ?? null,
      specials: ((m.seasons ?? []).find((x: any) => x.season_number === 0)?.episode_count) || 0,
      last_air_date: m.last_air_date ?? null,
      next_episode: m.next_episode_to_air ? { season: m.next_episode_to_air.season_number, episode: m.next_episode_to_air.episode_number, air_date: m.next_episode_to_air.air_date } : null,
      cast: (m.credits?.cast ?? []).slice(0, 8).map((c: any) => ({ name: c.name, role: c.character })),
      countries: m.origin_country ?? [], language: m.original_language
    },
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



/** Loose title key for matching across sites: no punctuation, no filler words ("VR", "Edition", "The"…). */
const NOISE = new Set(['the', 'vr', 'edition', 'goty', 'game', 'of', 'year', 'definitive', 'complete', 'deluxe', 'directors', 'cut', 'enhanced', 'standard', 'digital', 'ultimate']);
function looseKey(s: string): string {
  return s.toLowerCase().replace(/[δΔ]/g, ' delta ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter((w) => w && !NOISE.has(w)).join(' ');
}
/** Same title? Exact loose key, or one is the other plus a little (with a matching year). */
function sameTitle(a: string, b: string, yearOk = true): boolean {
  const x = looseKey(a), y = looseKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (!yearOk || !long.startsWith(short + ' ') || long.length - short.length > 14) return false;
  // a sequel number in the extra words means a different game ("Hades" ≠ "Hades II")
  return !/\b(\d+|ii|iii|iv|v|vi|vii|viii|ix|x)\b/.test(long.slice(short.length));
}

// ---------- Metacritic (unofficial: the same backend the metacritic.com site uses) ----------
// 1) search Metacritic by title (type + year must fit) → its score and page slug;
// 2) no score in the search result → read the score from the title's page (JSON-LD aggregateRating).
// The site's public key is read from metacritic.com and cached; a known key is the fallback.
const MC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MC_FALLBACK_KEY = '1MOZgmNFxvmljaQR1X9KAij9Mo4xAY3u';
const MC_TYPE: Record<string, { id: number; path: string }> = { game: { id: 13, path: 'game' }, movie: { id: 2, path: 'movie' }, tv: { id: 1, path: 'tv' } };
async function mcFetch(url: string, ms = 6000): Promise<Response> {
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { headers: { 'User-Agent': MC_UA, Accept: 'application/json, text/html;q=0.9', Referer: 'https://www.metacritic.com/' }, signal: ac.signal }); }
  catch { return new Response(null, { status: 599 }); }
  finally { clearTimeout(tm); }
}
async function mcKey(db: any): Promise<string> {
  const { data } = await db.from('app_cache').select('value, expires_at').eq('key', 'mc_key').maybeSingle();
  if (data && data.expires_at && new Date(data.expires_at).getTime() > Date.now()) return data.value.key;
  const r = await mcFetch('https://www.metacritic.com/', 7000);
  const html = r.ok ? await r.text() : '';
  const key = html.match(/apiKey=([A-Za-z0-9]{20,})/)?.[1] ?? MC_FALLBACK_KEY;
  await db.from('app_cache').upsert({ key: 'mc_key', value: { key }, expires_at: new Date(Date.now() + 3 * 864e5).toISOString() });
  return key;
}
const mcNorm = (x: string) => x.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
async function mcPageScore(kind: string, slug: string): Promise<number | null> {
  const r = await mcFetch(`https://www.metacritic.com/${MC_TYPE[kind].path}/${slug}/`, 7000);
  if (!r.ok) return null;
  const html = await r.text();
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try { const ld = JSON.parse(m[1]); const v = Number(ld?.aggregateRating?.ratingValue); if (Number.isFinite(v) && v > 0) return Math.round(v); } catch { /* next block */ }
  }
  return null;
}
let mcNote = '';
/** What the last refresh couldn't find (shown after "Update the info"). */
let lastNotes: { metacritic: string | null; imdb: string | null } | null = null;
async function metacritic(db: any, kind: 'game' | 'movie' | 'tv', title: string, year: number | null, season?: number | null): Promise<{ score: number | null; url: string } | null> {
  mcNote = '';
  const key = await mcKey(db);
  const r = await mcFetch(`https://backend.metacritic.com/finder/metacritic/search/${encodeURIComponent(title)}/web?apiKey=${key}&offset=0&limit=12&mcoTypeId=${MC_TYPE[kind].id}`);
  let items: any[] = [];
  if (r.ok) items = (await r.json().catch(() => null))?.data?.items ?? [];
  else { mcNote = 'Metacritic search ' + r.status; if (r.status === 401 || r.status === 403) await db.from('app_cache').delete().eq('key', 'mc_key'); }
  const yearOf = (it: any) => Number(it.premiereYear ?? String(it.releaseDate ?? '').slice(0, 4)) || null;
  const yearFits = (it: any) => !year || !yearOf(it) || Math.abs((yearOf(it) as number) - year) <= 1;
  const same = items.filter((it) => mcNorm(it.title ?? '') === mcNorm(title));
  // exact name first; then a loose one ("Arizona Sunshine VR Remake" ≈ "Arizona Sunshine Remake") with a fitting year
  const hit = same.find(yearFits) ?? (same.length === 1 && !year ? same[0] : null) ?? items.find((it) => yearFits(it) && sameTitle(it.title ?? '', title, true));
  let slug: string | null = hit?.slug ?? null;
  let score: number | null = typeof hit?.criticScoreSummary?.score === 'number' ? hit.criticScoreSummary.score : null;
  // nothing from the search: try the page Metacritic would have for that name
  if (!slug) slug = title.toLowerCase().replace(/['’.]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (score === null) score = await mcPageScore(kind, slug);
  // TV: Metacritic scores seasons — a new show often has a score only on its season page
  if (score === null && kind === 'tv' && season) score = await mcPageScore(kind, slug + '/season-' + season);
  if (score === null) { mcNote = mcNote || 'Metacritic: no score for "' + title + '"'; return null; }
  return { score, url: `https://www.metacritic.com/${MC_TYPE[kind].path}/${slug}/` };
}

const ended = (t: any) => ['Ended', 'Canceled'].includes(t?.data?.status);
const stale = (iso: string, hours: number) => Date.now() - new Date(iso).getTime() > hours * 3600e3;

/** Make sure every season's episode list is cached; refresh running shows twice a day. */
async function ensureEpisodes(db: any, sourceId: string) {
  let { data: t } = await db.from('titles').select('*').eq('kind', 'tv').eq('source', 'tmdb').eq('source_id', sourceId).maybeSingle();
  // shows cached before specials existed don't know whether they have any → refresh them once (ended shows too)
  if (!t || t.data?.specials === undefined || (!ended(t) && stale(t.fetched_at, 12))) t = await fetchTv(db, sourceId);
  const { data: have } = await db.from('title_seasons').select('season, fetched_at').eq('title_id', t.id);
  const got = new Map((have ?? []).map((h: any) => [h.season, h.fetched_at]));
  const lastN = Math.max(0, ...(t.data?.seasons ?? []).map((x: any) => x.n));
  // season 0 = TMDB "Specials": cached like a season (re-checked weekly), counted only for the specials someone picks
  const all = [...(t.data?.seasons ?? []), ...(t.data?.specials ? [{ n: 0, name: 'Specials', air_date: null }] : [])];
  for (const s of all) {
    const f = got.get(s.n);
    // finished seasons never change; only the newest ones of a running show are re-checked
    if (f && (s.n === 0 ? !stale(f as string, 24 * 7) : (ended(t) || s.n < lastN - 1 || !stale(f as string, 12)))) continue;
    const r = await tmdbFetch('/tv/' + sourceId + '/season/' + s.n, { language: 'en-US' });
    if (!r.ok) continue;
    const j = await r.json();
    const episodes = (j.episodes ?? []).map((e: any) => ({ n: e.episode_number, name: e.name, air_date: e.air_date || null, runtime: e.runtime || null }));
    await db.from('title_seasons').upsert({ title_id: t.id, season: s.n, name: j.name ?? s.name, air_date: j.air_date || s.air_date, episodes, fetched_at: new Date().toISOString() }, { onConflict: 'title_id,season' });
  }
  return t;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json();
    // a poster for drawing the year-recap card: browsers can only draw pictures that come with CORS, so we pass them through.
    // Only known poster hosts; signed-in users only.
    if (body.action === 'image') {
      const auth = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data: who } = await auth.auth.getUser();
      if (!who?.user) return new Response('Sign in first', { status: 401, headers: CORS });
      let u: URL; try { u = new URL(String(body.url ?? '')); } catch { return new Response('Bad url', { status: 400, headers: CORS }); }
      const ok = u.protocol === 'https:' && /(^|\.)(tmdb\.org|igdb\.com|steamstatic\.com|steampowered\.com|hardcover\.app|openlibrary\.org|googleusercontent\.com|books\.google\.com|supabase\.co|rawg\.io|psnprofiles\.com|playstation\.com|xboxlive\.com)$/.test(u.hostname);
      if (!ok) return new Response('Host not allowed', { status: 400, headers: CORS });
      const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 Queued' } });
      const type = r.headers.get('content-type') ?? '';
      if (!r.ok || !type.startsWith('image/')) return new Response('No image', { status: 404, headers: CORS });
      const bytes = await r.arrayBuffer();
      if (bytes.byteLength > 5_000_000) return new Response('Too big', { status: 413, headers: CORS });
      return new Response(bytes, { headers: { ...CORS, 'content-type': type, 'cache-control': 'public, max-age=86400' } });
    }
    // one-off: fill missing Metascores (movies and shows) from Metacritic, a few titles per call
    if (body.action === 'mc_backfill') {
      const dbb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      const { data: list } = await dbb.from('titles').select('id, kind, title, year, data').in('kind', ['movie', 'tv']).is('metascore', null).is('data->>mc_checked', null).limit(12);
      let found = 0;
      for (const t of list ?? []) {
        const mc = await metacritic(dbb, t.kind, t.title, t.year).catch(() => null);
        const data = { ...(t.data ?? {}), mc_checked: new Date().toISOString(), ...(mc ? { mc_url: mc.url } : {}) };
        await dbb.from('titles').update({ ...(mc ? { metascore: mc.score } : {}), data }).eq('id', t.id);
        if (mc) found++;
      }
      const { count } = await dbb.from('titles').select('id', { count: 'exact', head: true }).in('kind', ['movie', 'tv']).is('metascore', null).is('data->>mc_checked', null);
      return Response.json({ checked: (list ?? []).length, found, left: count ?? 0 }, { headers: CORS });
    }
    if (body.kind === 'tv' && body.action !== 'images') {
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
      if (body.action === 'episodes') {
        const ids: string[] = (body.sourceIds ?? [body.sourceId]).filter(Boolean).slice(0, 10);
        for (const id of ids) { if (String(id).startsWith('tt')) continue; try { await ensureEpisodes(db, String(id)); } catch { /* keep going */ } }
        return Response.json({ ok: true }, { headers: CORS });
      }
      let sid = body.sourceId as string | undefined;
      if (!sid && typeof body.imdbId === 'string') {
        const f = await tmdbFetch('/find/' + body.imdbId, { external_source: 'imdb_id' });
        const fj = f.ok ? await f.json() : null;
        if (fj?.tv_results?.[0]) sid = String(fj.tv_results[0].id);
        else {
          const { data: have } = await db.from('titles').select('*').eq('kind', 'tv').eq('source', 'imdb').eq('source_id', body.imdbId).maybeSingle();
          if (have && !body.force) return Response.json({ title: have }, { headers: CORS });
          const t = await tvFromOmdb(db, body.imdbId);
          if (t) return Response.json({ title: t }, { headers: CORS });
        }
      }
      if (!sid) return Response.json({ error: 'Not found' }, { status: 404, headers: CORS });
      const { data: cached } = await db.from('titles').select('*').eq('kind', 'tv').eq('source', 'tmdb').eq('source_id', String(sid)).maybeSingle();
      if (cached && !body.force && (ended(cached) || !stale(cached.fetched_at, 12))) return Response.json({ title: cached }, { headers: CORS });
      lastNotes = null;
      const t = await fetchTv(db, String(sid));
      return Response.json({ title: t, notes: lastNotes }, { headers: CORS });
    }
    if (body.action === 'images') {
      const r = await tmdbFetch('/' + (body.kind === 'tv' ? 'tv' : 'movie') + '/' + body.sourceId + '/images', { include_image_language: 'en,null' });
      if (!r.ok) return Response.json({ backdrops: [], posters: [] }, { headers: CORS });
      const j = await r.json();
      const backdrops = (j.backdrops ?? []).sort((a: any, b: any) => (b.vote_count ?? 0) - (a.vote_count ?? 0)).slice(0, 24)
        .map((b: any) => ({ thumb: IMG + 'w780' + b.file_path, full: IMG + 'w1280' + b.file_path }));
      const pr = await tmdbFetch('/' + (body.kind === 'tv' ? 'tv' : 'movie') + '/' + body.sourceId + '/images', { include_image_language: 'en,null,ru' });
      const pj = pr.ok ? await pr.json() : { posters: [] };
      const posters = (pj.posters ?? []).sort((a: any, b: any) => (b.vote_count ?? 0) - (a.vote_count ?? 0)).slice(0, 30)
        .map((p: any) => ({ thumb: IMG + 'w185' + p.file_path, full: IMG + 'w342' + p.file_path }));
      return Response.json({ backdrops, posters }, { headers: CORS });
    }
    const { kind, force } = body;
    let sourceId = body.sourceId as string | undefined;
    const imdbIn = typeof body.imdbId === 'string' && /^tt\d{6,10}$/.test(body.imdbId) ? body.imdbId : null;
    if (kind !== 'movie' || (!sourceId && !imdbIn)) return Response.json({ error: 'kind=movie and sourceId or imdbId are required' }, { status: 400, headers: CORS });
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // IMDb id: prefer the TMDB movie; if TMDB doesn't have it (specials, shorts), build the title from OMDb
    if (!sourceId && imdbIn) {
      const f = await tmdbFetch('/find/' + imdbIn, { external_source: 'imdb_id' });
      const fj = f.ok ? await f.json() : null;
      const hit = fj?.movie_results?.[0];
      if (hit) sourceId = String(hit.id);
      else {
        const { data: have } = await db.from('titles').select('*').eq('kind', 'movie').eq('source', 'imdb').eq('source_id', imdbIn).maybeSingle();
        if (have && !force) return Response.json({ title: have }, { headers: CORS });
        const omdbKey = Deno.env.get('OMDB_API_KEY');
        const o = omdbKey ? await fetch(`https://www.omdbapi.com/?i=${imdbIn}&plot=full&apikey=${omdbKey}`) : null;
        const oj = o && o.ok ? await o.json() : null;
        if (!oj || oj.Response !== 'True') return Response.json({ error: 'Not found on TMDB or OMDb' }, { status: 404, headers: CORS });
        const list = (v: unknown) => String(v ?? '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'N/A');
        const rel = Date.parse(oj.Released); const relIso = Number.isFinite(rel) ? new Date(rel).toISOString().slice(0, 10) : null;
        const row = {
          kind: 'movie', source: 'imdb', source_id: imdbIn, imdb_id: imdbIn, title: oj.Title,
          release_date: relIso, year: num(String(oj.Year).slice(0, 4)), runtime: num(oj.Runtime),
          directors: list(oj.Director), genres: list(oj.Genre), overview: oj.Plot && oj.Plot !== 'N/A' ? oj.Plot : null,
          poster_url: oj.Poster && oj.Poster !== 'N/A' ? oj.Poster : null, backdrop_url: null,
          metascore: num(oj.Metascore) !== null ? Math.round(num(oj.Metascore)!) : null, imdb_rating: num(oj.imdbRating),
          data: { cast: list(oj.Actors).map((n) => ({ name: n, role: '' })), collection: null, countries: list(oj.Country), language: (list(oj.Language)[0] ?? '').slice(0, 2).toLowerCase() },
          fetched_at: new Date().toISOString()
        };
        const { data, error } = await db.from('titles').upsert(row, { onConflict: 'kind,source,source_id' }).select('*').single();
        if (error) return Response.json({ error: error.message }, { status: 500, headers: CORS });
        return Response.json({ title: data }, { headers: CORS });
      }
    }

    const { data: cached } = await db.from('titles').select('*').eq('kind', 'movie').eq('source', 'tmdb').eq('source_id', String(sourceId)).maybeSingle();
    // unreleased / recent movies change (dates, Metascore, ratings) → refresh daily; older ones monthly
    const relM = cached?.release_date ? new Date(cached.release_date).getTime() : null;
    const recentM = !relM || relM > Date.now() - 180 * 864e5;
    if (cached && !force && Date.now() - new Date(cached.fetched_at).getTime() < (recentM ? 864e5 : 30 * 864e5)) return Response.json({ title: cached }, { headers: CORS });

    const r = await tmdbFetch('/movie/' + sourceId, { language: 'en-US', append_to_response: 'credits,external_ids,release_dates' });
    if (!r.ok) return Response.json({ error: 'TMDB ' + r.status }, { status: 502, headers: CORS });
    const m = await r.json();
    const imdbId = m.imdb_id || m.external_ids?.imdb_id || null;

    let parts: unknown[] = [];
    if (m.belongs_to_collection?.id) {
      const c = await tmdbFetch('/collection/' + m.belongs_to_collection.id, { language: 'en-US' });
      if (c.ok) {
        const cj = await c.json();
        parts = (cj.parts ?? [])
          .filter((p: any) => p.release_date)
          .sort((a: any, b: any) => String(a.release_date).localeCompare(String(b.release_date)))
          .map((p: any) => ({ sourceId: String(p.id), title: p.title, year: Number(String(p.release_date).slice(0, 4)), posterUrl: p.poster_path ? IMG + 'w185' + p.poster_path : null }));
      }
    }

    let metascore: number | null = null, imdbRating: number | null = null;
    const omdbKey = Deno.env.get('OMDB_API_KEY');
    if (imdbId && omdbKey) {
      const o = await fetch(`https://www.omdbapi.com/?i=${imdbId}&apikey=${omdbKey}`);
      if (o.ok) { const oj = await o.json(); metascore = num(oj.Metascore); imdbRating = num(oj.imdbRating); }
    }
    let mcUrl: string | null = null;
    // Metascore: Metacritic first (it's the source — OMDb repeats it late), OMDb's only when Metacritic has none
    { const mc = await metacritic(db, 'movie', m.title, m.release_date ? Number(m.release_date.slice(0, 4)) : null).catch(() => null); if (mc) { if (mc.score != null) metascore = mc.score; mcUrl = mc.url; } }
    const mcMiss = metascore == null ? mcNote || 'Metacritic: no score yet' : null;
    // a source that fails or has nothing this time never wipes a score found before
    if (metascore == null && cached?.metascore != null) metascore = cached.metascore;
    if (imdbRating == null && cached?.imdb_rating != null) imdbRating = cached.imdb_rating;
    if (!mcUrl && cached?.data?.mc_url) mcUrl = cached.data.mc_url;
    const movieNotes = { metacritic: metascore == null ? mcMiss : null, imdb: imdbRating == null ? (imdbId ? 'IMDb (OMDb) has no rating yet' : 'No IMDb id on TMDB yet') : null };
    // digital release (TMDB type 4): the US date, else the earliest anywhere
    const digital = (() => {
      const all: { c: string; d: string }[] = [];
      for (const c of (m.release_dates?.results ?? []) as any[]) for (const x of c.release_dates ?? []) if (x.type === 4 && x.release_date) all.push({ c: c.iso_3166_1, d: String(x.release_date).slice(0, 10) });
      const us = all.filter((x) => x.c === 'US').sort((a, b) => a.d.localeCompare(b.d))[0];
      const any = all.sort((a, b) => a.d.localeCompare(b.d))[0];
      return us ? { date: us.d, country: 'US' } : any ? { date: any.d, country: any.c } : null;
    })();

    const row = {
      kind: 'movie', source: 'tmdb', source_id: String(m.id), imdb_id: imdbId,
      title: m.title,
      release_date: m.release_date || null,
      year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
      runtime: m.runtime || null,
      directors: (m.credits?.crew ?? []).filter((c: any) => c.job === 'Director').map((c: any) => c.name),
      genres: (m.genres ?? []).map((g: any) => g.name),
      overview: m.overview || null,
      poster_url: m.poster_path ? IMG + 'w342' + m.poster_path : null,
      backdrop_url: m.backdrop_path ? IMG + 'w1280' + m.backdrop_path : null,
      metascore: metascore !== null ? Math.round(metascore) : null,
      imdb_rating: imdbRating,
      data: {
        mc_url: mcUrl, digital,
        cast: (m.credits?.cast ?? []).slice(0, 8).map((c: any) => ({ name: c.name, role: c.character })),
        collection: m.belongs_to_collection ? { id: m.belongs_to_collection.id, name: m.belongs_to_collection.name, parts } : null,
        countries: (m.production_countries ?? []).map((c: any) => c.name),
        language: m.original_language, budget: m.budget || null, revenue: m.revenue || null, tagline: m.tagline || null
      },
      fetched_at: new Date().toISOString()
    };
    const { data, error } = await db.from('titles').upsert(row, { onConflict: 'kind,source,source_id' }).select('*').single();
    if (error) return Response.json({ error: error.message }, { status: 500, headers: CORS });
    return Response.json({ title: data, notes: movieNotes }, { headers: CORS });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500, headers: CORS });
  }
});
