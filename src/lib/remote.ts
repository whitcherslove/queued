import { supabase } from './supabase';
import type { ChatMsg, ItemLog, LibItem, LogRow, Mark, Overrides, SearchHit, SeasonEps, SeasonRating, Section, Status, Title } from './types';

export async function searchTitles(q: string, kind: 'movie' | 'tv'): Promise<SearchHit[]> {
  const { data, error } = await supabase.functions.invoke('search', { body: { q, kind } });
  if (error) throw error;
  return (data?.results ?? []) as SearchHit[];
}

/** "Update the info": fetch a movie or show again and say what the sources still don't have. */
export async function refreshTitleInfo(kind: 'movie' | 'tv', sourceId: string): Promise<{ title: Title; notes: { metacritic: string | null; imdb: string | null } | null }> {
  const { data, error } = await supabase.functions.invoke('title', { body: { kind, sourceId, force: true } });
  if (error) throw error;
  if (!data?.title) throw new Error(data?.error || 'No title returned');
  return { title: data.title as Title, notes: data.notes ?? null };
}

export async function ensureTitle(kind: 'movie' | 'tv', sourceId: string, force = false): Promise<Title> {
  const { data, error } = await supabase.functions.invoke('title', { body: { kind, sourceId, force } });
  if (error) throw error;
  if (!data?.title) throw new Error(data?.error || 'No title returned');
  return data.title as Title;
}

const LIB_BASE = 'id, title_id, section, status, up_next, position, tier, score, rewatch, overrides, plan_from, plan_to, plan_seasons, run_started_at, started_on, platform, coop, progress, format, position_at, progress_at, updated_at, private, coop_with, platinum, steam_appid, steam_complete, created_at';
const LIB_FIELDS = LIB_BASE + ', title:titles(*)';
// Lists only need what the rows show. Movies skip the heavy "data" (cast, collection, budget…) — the card loads it when opened.
// Shows keep "data": seasons and status drive Watching / Caught up.
const TITLE_LIST = 'id, kind, source, source_id, imdb_id, title, release_date, year, runtime, directors, genres, overview, poster_url, backdrop_url, metascore, imdb_rating, fetched_at';
// shows and games need their "data" in lists too (seasons / time to beat, platforms)
const listFields = (_section: Section) => LIB_BASE + ', title:titles(' + TITLE_LIST + ', data)';   // every section brings the title's data, so cards open complete

/** The server returns at most 1000 rows per request, so long lists are read page by page. */
export async function allPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export async function loadLibrary(section: Section): Promise<LibItem[]> {
  return allPages<LibItem>((a, b) => supabase.from('library').select(listFields(section)).eq('section', section).order('position').order('id').range(a, b) as never);
}

/** Journal rows without a copy of the title; the caller attaches the library item it already has. */
export type LogLite = Omit<LogRow, 'library'>;
export async function loadLogs(section: Section): Promise<LogLite[]> {
  return allPages<LogLite>((a, b) => supabase.from('logs')
    .select('id, library_id, scope, season_from, season_to, seasons, watched_at, created_at, tier, score, rewatch, dropped, platform, coop, format, position, library:library!inner(section)')
    .eq('library.section', section).eq('folded', false).order('watched_at', { ascending: false }).order('id').range(a, b) as never);
}

/** Fresh list-sized rows for some shows (after the background refresh). */
export async function loadShowTitles(sourceIds: string[]): Promise<Title[]> {
  if (!sourceIds.length) return [];
  const { data, error } = await supabase.from('titles').select(TITLE_LIST + ', data').eq('kind', 'tv').eq('source', 'tmdb').in('source_id', sourceIds);
  if (error) throw error;
  return (data ?? []) as unknown as Title[];
}

export async function addToBacklog(titleId: string, section: Section, position: number, extra: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await supabase.from('library').insert({ title_id: titleId, section, position, ...extra }).select('id').single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function setUpNext(id: string, upNext: boolean, position: number): Promise<void> {
  const { error } = await supabase.from('library').update({ up_next: upNext, position }).eq('id', id);
  if (error) throw error;
}

export async function removeFromLibrary(id: string): Promise<void> {
  const { error } = await supabase.from('library').delete().eq('id', id);
  if (error) throw error;
}

export async function saveLibraryOrder(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id, i) => supabase.from('library').update({ position: i + 1 }).eq('id', id)));
}

export async function saveLogOrder(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id, i) => supabase.from('logs').update({ position: i + 1 }).eq('id', id)));
}

export async function resetLogOrder(ids: string[]): Promise<void> {
  if (ids.length) await supabase.from('logs').update({ position: null }).in('id', ids);
}

export async function ensureTitleByImdb(imdbId: string, force = false, kind: 'movie' | 'tv' = 'movie'): Promise<Title> {
  const { data, error } = await supabase.functions.invoke('title', { body: { kind, imdbId, force } });
  if (error) throw error;
  if (!data?.title) throw new Error(data?.error || 'Not found');
  return data.title as Title;
}

export async function loadItem(id: string): Promise<LibItem> {
  const { data, error } = await supabase.from('library').select(LIB_FIELDS).eq('id', id).single();
  if (error) throw error;
  return data as unknown as LibItem;
}

export async function loadItemLogs(libraryId: string): Promise<ItemLog[]> {
  const { data, error } = await supabase.from('logs').select('id, watched_at, tier, score, rewatch, dropped, scope, season_from, season_to, seasons, platform, coop, coop_with, format, run_key').eq('library_id', libraryId).order('watched_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ItemLog[];
}

export async function updateItem(id: string, patch: Partial<{ status: Status; up_next: boolean; position: number; tier: string | null; score: number | null; rewatch: boolean; overrides: Overrides; plan_from: number | null; plan_to: number | null; plan_seasons: number[] | null; run_started_at: string | null; started_on: string | null }>): Promise<void> {
  const { error } = await supabase.from('library').update(patch).eq('id', id);
  if (error) throw error;
}

export async function insertLog(libraryId: string, log: Partial<ItemLog>): Promise<ItemLog> {
  const { data, error } = await supabase.from('logs').insert({ library_id: libraryId, ...log }).select('id, watched_at, tier, score, rewatch, dropped, scope, season_from, season_to, seasons, platform, coop, coop_with, format, run_key').single();
  if (error) throw error;
  return data as ItemLog;
}

/** A show's journal entry, written once: asking again for the same seasons in the same viewing returns the entry already there. */
export async function addShowLog(libraryId: string, log: Partial<ItemLog>): Promise<ItemLog> {
  const { data, error } = await supabase.rpc('add_show_log', { lid: libraryId, p: log });
  if (error) throw error;
  return data as ItemLog;
}

export async function updateLog(id: string, patch: Partial<ItemLog>): Promise<void> {
  const { error } = await supabase.from('logs').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteLog(id: string): Promise<void> {
  const { error } = await supabase.from('logs').delete().eq('id', id);
  if (error) throw error;
}

export async function loadChat(libraryId: string): Promise<ChatMsg[]> {
  const { data, error } = await supabase.from('chats').select('id, role, content, created_at').eq('library_id', libraryId).order('created_at');
  if (error) throw error;
  return (data ?? []) as ChatMsg[];
}

/** A server function's own error text (instead of "Edge Function returned a non-2xx status code"). */
async function fnError(error: unknown): Promise<Error> {
  let msg = (error as Error)?.message ?? 'Something went wrong';
  try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) msg = String(body.error); } catch { /* not JSON */ }
  return new Error(msg);
}

export async function askAi(libraryId: string, question: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { libraryId, question } });
  if (error) throw await fnError(error);
  if (!data?.answer) throw new Error(data?.error || 'No answer');
  return data.answer as string;
}

/** Content check of a book (AI): asked once, kept on the book; again = ask anew. */
export async function checkBookContent(libraryId: string, again = false): Promise<import('../components/Rows').BookContent> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { mode: 'content', libraryId, text: { again } } });
  if (error) throw await fnError(error);
  if (data?.error) throw new Error(data.error);
  return data.content;
}

/** Steam Deck check of a game (AI): asked once per Deck model, kept on the game; again = ask anew. */
export async function checkDeck(libraryId: string, model: 'any' | 'lcd' | 'oled', again = false): Promise<import('../components/Rows').DeckInfo> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { mode: 'deck', libraryId, text: { again, model } } });
  if (error) throw await fnError(error);
  if (data?.error) throw new Error(data.error);
  return data.deck;
}

export interface Owned { id: string; status: Status | string; up_next: boolean; tier?: string | null; score?: number | null; dropped?: boolean }

/** Your copies of these titles, with the rating of the latest viewing. */
export async function findOwnedBySource(sourceIds: string[], section: Section): Promise<Record<string, Owned>> {
  if (!sourceIds.length) return {};
  const { data } = await supabase.from('library').select('id, status, up_next, title:titles!inner(source_id), logs(watched_at, tier, score, dropped)').eq('section', section).in('titles.source_id', sourceIds);
  const out: Record<string, Owned> = {};
  (data ?? []).forEach((r: any) => {
    const last = (r.logs ?? []).slice().sort((a: any, b: any) => String(b.watched_at).localeCompare(String(a.watched_at)))[0];
    out[r.title.source_id] = { id: r.id, status: r.status, up_next: r.up_next, tier: last?.tier ?? null, score: last?.score ?? null, dropped: !!last?.dropped };
  });
  return out;
}

export type Pic = { thumb: string; full: string };
export async function loadImages(sourceId: string, kind: 'movie' | 'tv' = 'movie'): Promise<{ backdrops: Pic[]; posters: Pic[] }> {
  const { data, error } = await supabase.functions.invoke('title', { body: { action: 'images', sourceId, kind } });
  if (error) return { backdrops: [], posters: [] };
  return { backdrops: (data?.backdrops ?? []) as Pic[], posters: (data?.posters ?? []) as Pic[] };
}

/** Upload an image from the device to the user's own folder and return its public link. */
export async function uploadCover(file: File, kind: 'poster' | 'backdrop'): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  const uid = u.user?.id; if (!uid) throw new Error('Not signed in');
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${uid}/${kind}-${Date.now()}.${ext}`;
  const up = await supabase.storage.from('covers').upload(path, file, { contentType: file.type || 'image/jpeg' });
  if (up.error) throw up.error;
  return supabase.storage.from('covers').getPublicUrl(path).data.publicUrl;
}

// ---------- TV ----------
export async function refreshEpisodes(sourceIds: string[]): Promise<void> {
  if (!sourceIds.length) return;
  await supabase.functions.invoke('title', { body: { kind: 'tv', action: 'episodes', sourceIds } });
}

export async function loadEpisodes(titleIds: string[]): Promise<SeasonEps[]> {
  if (!titleIds.length) return [];
  return allPages<SeasonEps>((a, b) => supabase.from('title_seasons').select('title_id, season, name, air_date, episodes').in('title_id', titleIds).order('title_id').order('season').range(a, b));
}

export async function loadMarks(libraryIds: string[]): Promise<Mark[]> {
  if (!libraryIds.length) return [];
  return allPages<Mark>((a, b) => supabase.from('episode_marks').select('library_id, season, episode, watched_at').in('library_id', libraryIds).order('library_id').order('season').order('episode').range(a, b));
}

export async function setMarks(libraryId: string, eps: { season: number; episode: number }[], on: boolean): Promise<void> {
  if (!eps.length) return;
  if (on) {
    const now = new Date().toISOString();
    const { error } = await supabase.from('episode_marks').upsert(eps.map((e) => ({ library_id: libraryId, season: e.season, episode: e.episode, watched_at: now })), { onConflict: 'library_id,season,episode' });
    if (error) throw error;
  } else {
    for (const e of eps) {
      const { error } = await supabase.from('episode_marks').delete().eq('library_id', libraryId).eq('season', e.season).eq('episode', e.episode);
      if (error) throw error;
    }
  }
}

export const FIRST_RUN = '1970-01-01T00:00:00+00:00';
export const sameRun = (a: string | null | undefined, b: string | null | undefined) => new Date(a ?? FIRST_RUN).getTime() === new Date(b ?? FIRST_RUN).getTime();
export async function loadSeasonRatings(libraryId: string): Promise<SeasonRating[]> {
  const { data, error } = await supabase.from('season_ratings').select('library_id, season, tier, score, rated_at, run_key').eq('library_id', libraryId);
  if (error) throw error;
  return (data ?? []) as SeasonRating[];
}

/** runKey: the viewing it belongs to — a rewatch's start, or the first viewing ('1970-01-01') */
export async function saveSeasonRating(libraryId: string, season: number, patch: { tier?: string | null; score?: number | null }, runKey: string = FIRST_RUN): Promise<void> {
  const { error } = await supabase.from('season_ratings').upsert({ library_id: libraryId, season, run_key: runKey, ...patch, rated_at: (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })() }, { onConflict: 'library_id,season,run_key' });
  if (error) throw error;
}

/** Mark episodes with a given date, keeping any marks that already exist (and their dates). */
export async function addMarksAt(libraryId: string, eps: { season: number; episode: number }[], at: string): Promise<void> {
  for (let i = 0; i < eps.length; i += 500) {
    const { error } = await supabase.from('episode_marks').upsert(eps.slice(i, i + 500).map((e) => ({ library_id: libraryId, season: e.season, episode: e.episode, watched_at: at })), { onConflict: 'library_id,season,episode', ignoreDuplicates: true });
    if (error) throw error;
  }
}

// ---------- games (IGDB + RAWG + TheGamesDB + SteamGridDB via the "games" function) ----------
export interface GameHit { sourceId: string; title: string; year: number | null; releaseDate: string | null; posterUrl: string | null; type: string; parent: string | null; platforms: string[] }
export async function searchGames(q: string): Promise<GameHit[]> {
  const { data, error } = await supabase.functions.invoke('games', { body: { action: 'search', q } });
  if (error) throw error;
  return (data?.results ?? []) as GameHit[];
}
/** light = IGDB only (fast, for adding from search); the slow sources are filled in afterwards with force. */
/** "Update the info" for a game: fetch it again and say what the sources still don't have. */
export async function refreshGameInfo(igdbId: string): Promise<{ title: Title; notes: { metacritic: string | null; hltb: string | null } | null }> {
  const { data, error } = await supabase.functions.invoke('games', { body: { action: 'details', igdbId, force: true } });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return { title: data.title as Title, notes: data.notes ?? null };
}
export async function ensureGame(igdbId: string, force = false, light = false): Promise<Title> {
  const { data, error } = await supabase.functions.invoke('games', { body: { action: 'details', igdbId, force, light } });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data.title as Title;
}
export async function gameImages(titleId: string, platform?: string): Promise<{ posters: { url: string; label: string }[]; backdrops: { url: string; label: string }[] }> {
  const { data, error } = await supabase.functions.invoke('games', { body: { action: 'images', titleId, platform } });
  if (error) throw error;
  return data ?? { posters: [], backdrops: [] };
}

/** Your copies of these IGDB games (any game section), for the DLC list. */
export async function findOwnedGames(sourceIds: string[]): Promise<Record<string, Owned>> {
  if (!sourceIds.length) return {};
  const { data } = await supabase.from('library').select('id, status, up_next, section, title:titles!inner(source_id, kind)').in('section', ['console', 'pc', 'retro']).eq('titles.kind', 'game').in('titles.source_id', sourceIds);
  const out: Record<string, Owned> = {};
  (data ?? []).forEach((r: any) => { out[r.title.source_id] = { id: r.id, status: r.status, up_next: r.up_next }; });
  return out;
}

/** After the retro list changes: move each game to the section its platform now belongs to (Console ↔ Retro). */
export async function resyncGameSections(sectionFor: (platform: string) => string): Promise<number> {
  // all of them, page by page (a single read stops at 1000 rows)
  const data = await allPages<{ id: string; section: string; platform: string }>((a, b) => supabase.from('library').select('id, section, platform').in('section', ['console', 'retro']).not('platform', 'is', null).order('id').range(a, b) as never);
  const moves = (data ?? []).filter((r: any) => sectionFor(r.platform) !== r.section);
  await Promise.all(moves.map((r: any) => supabase.from('library').update({ section: sectionFor(r.platform) }).eq('id', r.id)));
  return moves.length;
}

/** Ask the AI to estimate how far you are (0–100 %) from what you describe ("just beat the second boss"). */
export async function estimateProgress(libraryId: string, text: string): Promise<{ progress: number; note: string }> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { libraryId, question: text, mode: 'progress' } });
  if (error) throw await fnError(error);
  if (data?.error) throw new Error(data.error);
  return { progress: Number(data.progress), note: String(data.note ?? '') };
}

/** Fill missing Metascores from Metacritic, one batch per call. */
export async function metascoreBackfill(): Promise<{ checked: number; found: number; left: number }> {
  const { data, error } = await supabase.functions.invoke('title', { body: { action: 'mc_backfill' } });
  if (error) throw error;
  return data;
}

/** Imported games: fill HLTB / Metacritic / RAWG, one small batch per call. */
export async function enrichGames(): Promise<{ done: number; left: number }> {
  const { data, error } = await supabase.functions.invoke('games', { body: { action: 'enrich' } });
  if (error) throw error;
  return data;
}

/** IGDB page link → game id (for pasting igdb.com/games/<slug>). */
export async function gameIdBySlug(slug: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('games', { body: { action: 'slug', slug } });
  if (error) throw error;
  return data?.id ?? null;
}

// ---------- everything at once (Home and Stats) ----------
export type Everything = { items: LibItem[]; logs: LogRow[] };
/** Library and journal of all sections, journal rows with their library item attached. */
export async function loadEverything(): Promise<Everything> {
  const secs: Section[] = ['movies', 'tv', 'console', 'pc', 'retro', 'books'];
  const [libs, logsLite] = await Promise.all([Promise.all(secs.map((x) => loadLibrary(x))), Promise.all(secs.map((x) => loadLogs(x)))]);
  const items = libs.flat();
  const byId = new Map(items.map((i) => [i.id, i]));
  const logs = logsLite.flat().filter((l) => byId.has(l.library_id)).map((l) => ({ ...l, library: byId.get(l.library_id)! })) as LogRow[];
  return { items, logs };
}
/** Dates of watched episodes since a day (for stats: episodes and the activity calendar). */
/** Every episode you've marked since a date, with its length in minutes (each episode's own; see my_mark_minutes). */
export async function loadMarkMinutes(since: string): Promise<{ watched_at: string; minutes: number }[]> {
  return allPages<{ watched_at: string; minutes: number }>((a, b) => supabase.rpc('my_mark_minutes', { since }).range(a, b) as never);
}
export interface MarkDetail { watched_at: string; minutes: number; library_id: string; season: number; episode: number }
/** Your marked episodes in a period, with the show and each episode's length (year recap). */
export async function loadMarksDetail(since: string, until: string): Promise<MarkDetail[]> {
  return allPages<MarkDetail>((a, b) => supabase.rpc('my_marks_detail', { since, until }).range(a, b) as never);
}
export async function loadMarkDates(since: string): Promise<string[]> {
  const rows = await allPages<{ watched_at: string }>((a, b) => supabase.from('episode_marks').select('watched_at').gte('watched_at', since).order('watched_at').range(a, b) as never);
  return rows.map((r) => r.watched_at);
}

// ---------- books (Hardcover + Open Library + Google Books via the "books" function) ----------
export interface BookHit { ref: string; source: string; title: string; displayTitle?: string; displayAuthors?: string[]; altRef?: string; authors: string[]; year: number | null; cover: string | null; pages: number | null; series: string | null; editions: number | null }
export async function searchBooks(q: string): Promise<BookHit[]> {
  const { data, error } = await supabase.functions.invoke('books', { body: { action: 'search', q } });
  if (error) throw await fnError(error);
  return (data?.results ?? []) as BookHit[];
}
/** raw = this exact entry (no switching to the Hardcover twin) — used for the Russian author */
export async function ensureBook(ref: string, force = false, raw = false): Promise<Title> {
  const { data, error } = await supabase.functions.invoke('books', { body: { action: 'details', ref, force, raw } });
  if (error) throw await fnError(error);
  if (data?.error) throw new Error(data.error);
  return data.title as Title;
}
export async function bookRefFromLink(url: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('books', { body: { action: 'link', url } });
  if (error) throw await fnError(error);
  return data?.ref ?? null;
}

/** Your copies of Hardcover books (for "More in <series>"), by Hardcover id. */
export async function findOwnedBooks(hcIds: string[]): Promise<Record<string, Owned>> {
  if (!hcIds.length) return {};
  const { data } = await supabase.from('library').select('id, status, up_next, title:titles!inner(source_id, kind, source)').eq('section', 'books').eq('titles.kind', 'book').eq('titles.source', 'hardcover').in('titles.source_id', hcIds);
  const out: Record<string, Owned> = {};
  (data ?? []).forEach((r: any) => { out[r.title.source_id] = { id: r.id, status: r.status, up_next: r.up_next }; });
  return out;
}

/** Covers of a book's editions (Hardcover, Open Library, Google Books) for "Edit details". */
export async function bookImages(ref: string, title: string, author: string, alt = ''): Promise<{ posters: { url: string; label: string }[]; backdrops: { url: string; label: string }[] }> {
  const { data, error } = await supabase.functions.invoke('books', { body: { action: 'images', ref, title, author, alt } });
  if (error) throw await fnError(error);
  return data ?? { posters: [], backdrops: [] };
}

/** A description translated by the AI (books found in Russian keep their good original description, in Russian). */
export async function translateText(text: string, lang: 'ru' | 'en'): Promise<string> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { mode: 'translate', text, lang } });
  if (error) throw await fnError(error);
  return String(data?.text ?? '');
}

/** "Tonight": the AI picks one item from your backlog for your time and mood. */
export async function pickTonight(wish: string, candidates: unknown[], liked: unknown[], skip: string[]): Promise<{ id: string; why: string }> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { mode: 'tonight', text: { wish, candidates, liked, skip } } });
  if (error) throw await fnError(error);
  if (data?.error) throw new Error(data.error);
  return data;
}

export interface RecapAi { verdict: string; roast: string[]; forecast: string[] }
/** Year recap: the AI's verdict on the year, three roast lines and three forecasts for next year. */
export async function recapAi(year: number, facts: unknown): Promise<RecapAi> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { mode: 'recap', text: { year, facts } } });
  if (error) throw await fnError(error);
  if (data?.error) throw new Error(data.error);
  return { verdict: String(data?.verdict ?? ''), roast: (data?.roast ?? []) as string[], forecast: (data?.forecast ?? []) as string[] };
}

/** A picture as a blob the browser may draw on a canvas (passed through our server when the host has no CORS). */
export async function imageBlob(url: string): Promise<Blob | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const base = (import.meta.env.VITE_SUPABASE_URL as string).replace(/\/$/, '');
  const r = await fetch(base + '/functions/v1/title', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'image', url })
  });
  if (!r.ok) return null;
  const b = await r.blob();
  return b.type.startsWith('image/') ? b : null;
}
