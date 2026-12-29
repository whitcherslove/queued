import { movieState } from '../lib/movie';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMsg, ItemLog, LibItem, Mark, SeasonEps, SeasonRating } from '../lib/types';
import type { Settings } from '../lib/theme';
import { DROPPED_COLOR, PICK_TIERS as TIERS, displayScore, imdbColor, metascoreColor, myScoreColor } from '../lib/scores';
import { latestLog, localDay, longDate, merged, metacriticSearch, releaseText, withLocalDay } from '../lib/logic';
import { shortCountries } from '../lib/logic';
import {
  askAi, deleteLog, insertLog, loadChat, loadEpisodes, loadItem, loadItemLogs, loadMarks, loadSeasonRatings,
  refreshEpisodes, removeFromLibrary, saveSeasonRating, setMarks, updateItem, updateLog, addMarksAt, FIRST_RUN, sameRun
} from '../lib/remote';
import { STATE_LABEL, coveredSeasons, mergeSpecials, specialsOf, shownState, epLabel, epRuntime, isEnded, logScope, logSeasons, planOf, progress, scopeLabel, seasonAir, seasonsName, seasonsOf, showState, showYears, todayIso } from '../lib/tv';
import { applyEpisodeMarks, bringBack, dropShow, moveToBacklog, startWatching } from '../lib/tvActions';
import ScoreRing from '../components/ScoreRing';
import DateField from '../components/DateField';
import ProgressRing from '../components/ProgressRing';
import Overview from '../components/Overview';
import { Ico, ListRow, RatingTiles, ScoreStepper } from '../components/Rate';
import ScopeSheet from '../components/ScopeSheet';
import { ChevBtn, IconBack, MoreBtn } from '../components/Icons';
import { inRun, sameKey, showRuns } from '../lib/runs';
import FriendsOnTitle from '../components/FriendsOnTitle';
import { useBackLayer } from '../lib/back';
import { usePress } from '../lib/press';
import { useLongPress } from '../lib/longpress';
import { EditDetails, QuickNumber, EYE_PLUS_ICON as EYE_PLUS, EXT_ICON as EXT, tierOfId as tierOf } from './MovieCard';

type ShowCardData = { it: LibItem; lg: ItemLog[]; ch: ChatMsg[]; ep: SeasonEps[]; mk: Mark[]; rt: SeasonRating[]; chP?: Promise<ChatMsg[]> };
const showCardCache = new Map<string, ShowCardData>();
const showCardLoading = new Map<string, Promise<ShowCardData>>();
async function fetchShowCard(itemId: string, titleId?: string): Promise<ShowCardData> {
  // the chat isn't waited for: the card opens without it, and it comes in a moment later (only the AI block shows it)
  const chP = loadChat(itemId).catch(() => [] as ChatMsg[]);
  const [it, lg, ep0, mk, rt] = await Promise.all([loadItem(itemId), loadItemLogs(itemId), titleId ? loadEpisodes([titleId]) : Promise.resolve(null), loadMarks([itemId]), loadSeasonRatings(itemId)]);
  const ep = ep0 ?? await loadEpisodes([it.title_id]);
  const d: ShowCardData = { it, lg, ch: showCardCache.get(itemId)?.ch ?? [], ep, mk, rt, chP };
  chP.then((ch) => { const c = showCardCache.get(itemId); if (c) showCardCache.set(itemId, { ...c, ch }); });
  showCardCache.set(itemId, d); return d;
}
/** Episode lists differ in a way you'd see (new episodes, dates, names)? */
const epSig = (ep: SeasonEps[]) => JSON.stringify(ep.map((s) => [s.season, s.air_date, (s.episodes ?? []).map((e) => [e.n, e.air_date, e.name, e.runtime])]).sort());
/** Start loading a show's card as soon as your finger touches its row — by the time it opens, it's there. */
export function prefetchShowCard(itemId: string, titleId?: string) {
  if (showCardCache.has(itemId) || showCardLoading.has(itemId)) return;
  const p = fetchShowCard(itemId, titleId).finally(() => showCardLoading.delete(itemId));
  showCardLoading.set(itemId, p); p.catch(() => undefined);
}

interface Props {
  openPast?: boolean;
  itemId: string; initial?: LibItem | null; initialLogs?: ItemLog[] | null; settings: Settings; openTake?: boolean;
  onPrev?: (() => void) | null; onNext?: (() => void) | null; enterFrom?: 'left' | 'right' | null;
  onClose: () => void; onChanged: () => void; topPos: number;
}
const CHIPS = ['Similar shows', 'Is it worth continuing?', 'Recap the last season', 'Fun facts'];
const scopeShort = (l: { scope?: string; season_from?: number | null; season_to?: number | null; seasons?: number[] | null }) => seasonsName(logSeasons(l));


const PIN = <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 4.5l4.5 4.5-3 1.5-3.5 3.5.5 4-1.5 1.5-3.5-3.5L4 20M8.5 11.5L12.5 15.5M15 4.5L12 7.5 8.5 7 7 8.5l3.5 3.5" /></svg>;

export default function ShowCard({ openPast, itemId, initial, initialLogs, settings, openTake, onPrev, onNext, enterFrom, onClose, onChanged, topPos }: Props) {
  const cached0 = showCardCache.get(itemId);
  const [item, setItem] = useState<LibItem | null>(cached0?.it ?? initial ?? null);
  const [logs, setLogs] = useState<ItemLog[]>(cached0?.lg ?? initialLogs ?? []);
  const [eps, setEps] = useState<SeasonEps[]>(cached0?.ep ?? []);
  const [marks, setMarksState] = useState<Mark[]>(cached0?.mk ?? []);
  const [ratings, setRatings] = useState<SeasonRating[]>(cached0?.rt ?? []);
  const [chat, setChat] = useState<ChatMsg[]>(cached0?.ch ?? []);
  const [ready, setReady] = useState(!!cached0);
  const [takeOpen, setTakeOpen] = useState(!!openTake);
  const [runTab, setRunTab] = useState<string>('now');
  const [earlierOpen, setEarlierOpen] = useState(false);   // "+N earlier" viewings in My take
  const [vwAll, setVwAll] = useState(false);               // "N earlier viewings" in Viewings
  // Viewings: a card like My take, open by default; folding is remembered
  const [viewOpen, setViewOpen] = useState(() => { try { return localStorage.getItem('queued.viewings') !== 'closed'; } catch { return true; } });
  const toggleViewings = () => { const v = !viewOpen; setViewOpen(v); try { localStorage.setItem('queued.viewings', v ? 'open' : 'closed'); } catch { /* ignore */ } };   // viewing tabs: this rewatch / the first watch
  const takePress = usePress(), aiPress = usePress(), seasonsPress = usePress(), statusPress = usePress();
  const [confirmDrop, setConfirmDrop] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [justFinished, setJustFinished] = useState(false);
  const [rateFocus, setRateFocus] = useState<number | null>(null);
  const [openS, setOpenS] = useState<Record<number, boolean>>({});
  const [aiOpen, setAiOpen] = useState(false);
  const [ovOpen, setOvOpen] = useState(false);
  const [quick, setQuick] = useState<null | 'metascore' | 'imdb_rating'>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [scopeFor, setScopeFor] = useState<'' | 'plan' | 'rewatch' | 'more'>('');
  const [delView, setDelView] = useState<string | null>(null);
  const [editLog, setEditLog] = useState<string | null>(null);
  const [scopeLog, setScopeLog] = useState<ItemLog | null>(null);
  const [pastStep, setPastStep] = useState<'' | 'seasons' | 'details'>(openPast ? 'seasons' : '');
  const [pastSeasons, setPastSeasons] = useState<number[] | null>(null);
  const [pastMode, setPastMode] = useState<'past' | 'now'>('past');
  const [seasonsOpen, setSeasonsOpen] = useState(initial?.status === 'playing');
  const [whatNow, setWhatNow] = useState(false);
  const [preview, setPreview] = useState<number | null | undefined>(undefined);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const scale = settings.scale;
  useBackLayer(editOpen, () => setEditOpen(false));
  useBackLayer(!!quick, () => setQuick(null));
  useBackLayer(!!scopeFor, () => setScopeFor(''));
  useBackLayer(!!scopeLog, () => setScopeLog(null));
  useBackLayer(!!pastStep, () => setPastStep(''));
  useBackLayer(whatNow, () => setWhatNow(false));

  // swipe to the previous / next show (DOM transforms while dragging, like the movie card)
  const swipeEl = useRef<HTMLDivElement>(null);
  const settled = useRef(false); const settleNow = useRef<() => void>(() => {});
  // everything out is watched but the show is still in Watching (marks came in a race or another way) → close it now, once
  useEffect(() => { settleNow.current(); });
  const marksNow = useRef<typeof marks>([]); const itemNow = useRef<LibItem | null>(null); const queue = useRef<Promise<void>>(Promise.resolve());
  const raf = useRef(0);
  const swRef = useRef<{ x: number; y: number; mode: '' | 'h' | 'v'; dx: number; vx: number; lx: number; lt: number } | null>(null);
  const lastSwipe = useRef(0);
  const paint = (dx: number) => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => { const el = swipeEl.current; if (!el) return; el.style.transition = 'none'; el.style.transform = `translate3d(${dx}px,0,0)`; el.style.opacity = String(1 - Math.min(Math.abs(dx) / 800, 0.25)); }); };
  const snapBack = () => { cancelAnimationFrame(raf.current); const el = swipeEl.current; if (!el) return; el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s ease'; el.style.transform = ''; el.style.opacity = ''; };
  const swipe = {
    onPointerDown: (e: React.PointerEvent) => { if (e.button > 0 || (e.target as HTMLElement).closest('input, textarea, .chips.scroll, .chat-log, .no-swipe, .ep-row')) return; swRef.current = { x: e.clientX, y: e.clientY, mode: '', dx: 0, vx: 0, lx: e.clientX, lt: e.timeStamp }; },
    onPointerMove: (e: React.PointerEvent) => {
      const st = swRef.current; if (!st) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.mode) { if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { st.mode = 'h'; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ } } else if (Math.abs(dy) > 14) { st.mode = 'v'; return; } }
      if (st.mode === 'h') { const dt = e.timeStamp - st.lt; if (dt > 0) st.vx = 0.7 * st.vx + 0.3 * ((e.clientX - st.lx) / dt); st.lx = e.clientX; st.lt = e.timeStamp; const edge = (dx > 0 && !onPrev) || (dx < 0 && !onNext); st.dx = edge ? dx * 0.2 : dx; paint(st.dx); }
    },
    onPointerUp: () => {
      const st = swRef.current; swRef.current = null; if (!st || st.mode !== 'h') return;
      lastSwipe.current = Date.now();
      const dx = st.dx, flick = Math.abs(st.vx) > 0.4 && Math.abs(dx) > 25;
      if ((dx < -60 || (flick && st.vx < 0)) && onNext) onNext(); else if ((dx > 60 || (flick && st.vx > 0)) && onPrev) onPrev(); else snapBack();
    },
    onPointerCancel: () => { if (swRef.current?.mode === 'h') snapBack(); swRef.current = null; },
    onClickCapture: (e: React.MouseEvent) => { if (Date.now() - lastSwipe.current < 350) { e.preventDefault(); e.stopPropagation(); } }
  };

  const reload = useCallback(async () => {
    // everything in parallel (we already know the show from the list), so the card appears in one go
    const { it, lg, ch, ep, mk, rt, chP } = await (showCardLoading.get(itemId) ?? fetchShowCard(itemId, initial?.title_id));
    setItem(it); setLogs(lg); setChat(ch); setEps(ep); setMarksState(mk); setRatings(rt); setReady(true);
    chP?.then(setChat);
    return { it, ep };
  }, [itemId]);
  useEffect(() => {
    reload().then(async ({ it, ep }) => {
      // running shows (and old saves without specials): check TMDB quietly — the card changes only if something did
      const sp = (it.title.data as { specials?: number } | null)?.specials;
      const need = ep.length < seasonsOf(it.title).length || !isEnded(it.title) || sp === undefined || (sp > 0 && !ep.some((e) => e.season === 0));
      if (!need) return;
      await refreshEpisodes([it.title.source_id]);
      const [it2, ep2] = await Promise.all([loadItem(itemId), loadEpisodes([it.title_id])]);
      const titleChanged = JSON.stringify(it2.title) !== JSON.stringify(it.title);
      const epChanged = epSig(ep2) !== epSig(ep);
      if (!titleChanged && !epChanged) return;
      if (titleChanged) setItem((cur) => (cur ? { ...cur, title: it2.title } : it2));
      if (epChanged) setEps(ep2);
      const c = showCardCache.get(itemId); if (c) showCardCache.set(itemId, { ...c, it: { ...c.it, title: it2.title }, ep: ep2 });
      onChanged();
    }).catch(() => setError('Couldn’t load this show.'));
  }, [reload]);

  const t = useMemo(() => (item ? merged(item.title, item.overrides) : null), [item]);
  const epHandler = useRef<(k: string) => void>(() => {});
  const epPress = useLongPress((k) => epHandler.current(k));
  // the card appears in one go once everything is here (like movies): no half page that fills in
  if (!item || !t || !ready) return <div className="card-screen"><div className="card-loading">{error || 'Loading…'}</div></div>;

  const picked = specialsOf(item);
  const epsView = mergeSpecials(eps, picked);   // seasons with your picked specials inside
  const p = progress(item, t, eps, marks);
  const status = item.status, isBack = status === 'backlog', isPlaying = status === 'playing', isDone = status === 'done' || status === 'dropped';
  const last = latestLog(logs);
  const since = item.run_started_at ?? '';
  const rewatchNow = !!item.rewatch && (item.status === 'backlog' || item.status === 'playing');
  // every viewing of the show: tabs in My take, groups in Viewings
  const runs = showRuns(logs, { rewatching: rewatchNow, since: since || null, playing: item.status === 'playing', ongoing: !isEnded(t) });
  const hasTabs = runs.length >= 2;
  const stateRunIdx = rewatchNow ? runs.findIndex((r) => r.current) : runs.length - 1;   // the viewing the state card is about
  const selIdx = runTab === 'now' ? stateRunIdx : runs.findIndex((r) => r.key === runTab);
  const pastRun = hasTabs && selIdx >= 0 && selIdx !== stateRunIdx ? runs[selIdx] : null;
  const firstLog = pastRun ? pastRun.logs[pastRun.logs.length - 1] ?? null : null;   // the entry that closed that viewing
  const onFirst = !!pastRun;   // an earlier viewing is shown
  // the viewing going on: a rewatch → its start; otherwise the latest viewing (a new season continues it)
  const curKey = rewatchNow && since ? since : (runs.filter((r) => !r.current).slice(-1)[0]?.key ?? FIRST_RUN);
  const tabKey = pastRun ? pastRun.key : curKey;
  const ratingsTab = ratings.filter((r) => sameRun(r.run_key, tabKey));
  const firstCovers = (n: number) => !!pastRun && pastRun.logs.some((l) => !l.dropped && (() => { const ls = logSeasons(l); return !ls || ls.includes(n); })());
  const runLog = logs.find((l) => since && l.watched_at >= since) ?? null;
  const currentLog = firstLog ?? (isDone ? (runLog ?? last) : null);   // an earlier viewing open in the tabs → its entry
  const planned = (isBack || isPlaying) && logs.length > 0;
  // My take = your overall rating of the show. It's not tied to season ratings or to journal entries.
  // During a rewatch, My take is the rewatch's own rating (kept apart until it's finished); the cover keeps the last finished one.
  const runOv = ((item.overrides as Record<string, unknown> | null) ?? {}) as { run_tier?: string | null; run_score?: number | null };
  // My take: an earlier viewing → its own entry's rating; a rewatch → the rewatch's own; else the show's
  const takeTier = firstLog ? firstLog.tier ?? null : rewatchNow ? runOv.run_tier ?? null : item.tier;
  const tr = tierOf(takeTier);
  const origTr = tierOf(item.tier);
  const score = firstLog ? firstLog.score ?? null : rewatchNow ? runOv.run_score ?? null : item.score;
  const tileScore = item.score;
  const seasons = seasonsOf(t);
  const plan = planOf(item);
  const planLabel = scopeLabel(plan, t);
  // An episode shows as watched whenever it's marked. Only during a rewatch, marks from before it started look faded ("seen before").
  const rewatching = !!item.rewatch && (isBack || isPlaying);
  const inPlanSeason = (n: number) => !plan || plan.includes(n);
  const markOf = (s: number, e: number) => marks.find((m) => m.season === s && m.episode === e);
  const runSeen = (s: number, e: number) => { const m = markOf(s, e); return !!m && (!rewatching || !inPlanSeason(s) || m.watched_at >= since); };
  /** watched in the viewing shown: the earlier one counts its marks from before this rewatch, or the whole season if its entry covers it */
  const seenIn = (s: number, e: number) => (pastRun ? firstCovers(s) || marks.some((m) => m.season === s && m.episode === e && inRun(m.watched_at, runs, selIdx)) : runSeen(s, e));
  const seenBefore = (s: number, e: number) => { const m = markOf(s, e); return !!m && !runSeen(s, e); };
  const today = todayIso();

  // after a change: the show's row, entries, marks and season ratings — not the episode lists or the chat (they don't change)
  const reloadLight = async () => {
    const [it, lg, mk, rt] = await Promise.all([loadItem(itemId), loadItemLogs(itemId), loadMarks([itemId]), loadSeasonRatings(itemId)]);
    setItem(it); setLogs(lg); setMarksState(mk); setRatings(rt);
    const c = showCardCache.get(itemId); if (c) showCardCache.set(itemId, { ...c, it, lg, mk, rt });
  };
  const changed = async () => { await reloadLight(); onChanged(); };
  const guard = (fn: () => Promise<void>) => async () => { try { setError(''); await fn(); await changed(); } catch (e) { const m = (e as { message?: string } | null)?.message; setError('Something went wrong. Try again.' + (m ? ' (' + m + ')' : '')); } };

  // taps queue up and each one works from the latest marks — quick taps on several seasons can't miss each other
  settleNow.current = () => {
    if (settled.current || !ready || item.status !== 'playing' || !eps.length) return;
    if (progress(item, t, eps, marks).complete) { settled.current = true; void applyMarks([], true); }
  };
  marksNow.current = marks; itemNow.current = item;
  const applyMarks = (list: { season: number; episode: number }[], on: boolean) => { queue.current = queue.current.then(() => applyMarksNow(list, on)); return queue.current; };
  const applyMarksNow = (list: { season: number; episode: number }[], on: boolean) => guard(async () => {
    const marks = marksNow.current, item = itemNow.current!;
    // a season is "done" when it has fully aired and every episode of it is marked (during a rewatch: marked in this rewatch);
    // a season still airing is never "finished", however caught up you are
    const seasonDone = (n: number, ms: typeof marks) => {
      const all = eps.find((e) => e.season === n)?.episodes ?? [];
      const aired = all.filter((e) => e.air_date && e.air_date <= today);
      return aired.length > 0 && aired.length === all.length && aired.every((e) => ms.some((m) => m.season === n && m.episode === e.n && (!rewatching || !inPlanSeason(n) || m.watched_at >= since)));
    };
    const touched = [...new Set(list.map((x) => x.season))];
    const before = new Set(touched.filter((n) => seasonDone(n, marks)));
    const r = await applyEpisodeMarks(item, t, eps, marks, logs, list, on);
    marksNow.current = r.marks; setMarksState(r.marks);
    if (r.finished) itemNow.current = { ...item, status: 'done' } as LibItem;   // the next queued tap must not close it twice
    const justDone = on ? touched.filter((n) => !before.has(n) && seasonDone(n, r.marks)).sort((a, b) => b - a)[0] : undefined;
    // finishing a season → rate that season; My take (the show's overall rating) opens by itself only when no season was just finished
    if (r.finished && justDone == null) { setJustFinished(true); setTakeOpen(true); }
    if (justDone != null) {
      // finished a season → straight to rating it
      setSeasonsOpen(true); setOpenS((o) => ({ ...o, [justDone]: true })); setRateFocus(justDone);
      window.setTimeout(() => document.getElementById('season-rate-' + justDone)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
      window.setTimeout(() => setRateFocus(null), 2600);
    } else if (r.finished) window.setTimeout(() => document.getElementById('my-take')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
  })();
  /** Rating a season you're in the middle of (fully aired) = you've seen it: its remaining episodes get marked, so it's finished (once). */
  const finishByRating = (n: number) => {
    const it = itemNow.current; if (!it || onFirst || it.status !== 'playing' || !inPlanSeason(n)) return;
    const all = eps.find((e) => e.season === n)?.episodes ?? [];
    if (!all.length || all.some((e) => !e.air_date || e.air_date > today)) return;   // still airing: just the rating
    const ms = marksNow.current;
    const left = all.filter((e) => !ms.some((m) => m.season === n && m.episode === e.n && (!rewatching || !inPlanSeason(n) || m.watched_at >= since)));
    if (left.length === all.length) return;   // not started: rating a season you haven't begun doesn't tick it all
    if (left.length) void applyMarks(left.map((e) => ({ season: n, episode: e.n })), true);
  };
  const rateSeason = async (n: number, patch: { tier?: string | null; score?: number | null }) => { await setSeasonRating(n, patch); finishByRating(n); };
  const airedUpTo = (s: number, e: number) => {
    const out: { season: number; episode: number }[] = [];
    seasons.filter((x) => x.n <= s && (!plan || plan.includes(x.n))).forEach((x) => {
      (eps.find((y) => y.season === x.n)?.episodes ?? []).forEach((ep) => { if ((x.n < s || ep.n <= e) && ep.air_date && ep.air_date <= today && !runSeen(x.n, ep.n)) out.push({ season: x.n, episode: ep.n }); });
    });
    return out;
  };
  epHandler.current = (key) => { const [s, e] = key.split(':').map(Number); applyMarks(airedUpTo(s, e), true); };

  // Ratings, one source of truth: an entry for ONE season and that season's rating are the same thing.
  // Entries for several seasons / the full series carry their own "Overall" rating.
  const singleOf = (l: { scope?: string; season_from?: number | null; season_to?: number | null; seasons?: number[] | null }) => { const ls = logSeasons(l); return ls && ls.length === 1 ? ls[0] : null; };
  const setLogRating = async (l: ItemLog, patch: { tier?: string | null; score?: number | null }) => {
    await updateLog(l.id, patch);
    const n = singleOf(l); if (n != null) await saveSeasonRating(item.id, n, patch, l.run_key ?? FIRST_RUN);   // the season rating of the viewing this entry belongs to
  };
  const setSeasonRating = async (n: number, patch: { tier?: string | null; score?: number | null }) => {
    await saveSeasonRating(item.id, n, patch, tabKey);
    // only this viewing's own one-season entry — never another viewing's
    const l = logs.filter((x) => singleOf(x) === n && sameRun(x.run_key, tabKey)).sort((a, b) => b.watched_at.localeCompare(a.watched_at))[0];
    if (l) await updateLog(l.id, patch);
  };
  const freshEntry = (() => { const l = runLog ?? last; if (!l || singleOf(l) != null) return null; return runLog || Date.now() - new Date(l.watched_at).getTime() < 30 * 864e5 ? l : null; })();
  const syncFresh = (patch: { tier?: string | null; score?: number | null }) => { const l = freshEntry; if (!l) return; setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, ...patch } : x))); updateLog(l.id, patch).catch(() => undefined); };
  const toggleLogRewatch = (l: ItemLog) => { const v = !l.rewatch; setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, rewatch: v } : x))); updateLog(l.id, { rewatch: v }).then(onChanged).catch(() => setError('Couldn’t save. Try again.')); };
  const saveRun = (patch: { run_tier?: string | null; run_score?: number | null }) => { const ov = { ...((item.overrides as Record<string, unknown>) ?? {}), ...patch }; setItem({ ...item, overrides: ov } as never); updateItem(item.id, { overrides: ov } as never).then(onChanged).catch(() => setError('Couldn’t save. Try again.')); };
  const latestDone = !!firstLog && runs.filter((r) => !r.current).slice(-1)[0]?.key === pastRun?.key;
  const ratePast = (patch: { tier?: string | null; score?: number | null }) => { const l = firstLog!; setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, ...patch } : x))); guard(async () => { await setLogRating(l, patch); if (latestDone) await updateItem(item.id, patch as never); })(); };
  const pickTier = (id: string) => { if (!id) return; if (firstLog) { ratePast({ tier: firstLog.tier === id ? null : id }); return; } if (rewatchNow) { saveRun({ run_tier: runOv.run_tier === id ? null : id }); return; } const v = item.tier === id ? null : id; syncFresh({ tier: v }); optimistic(() => setItem({ ...item, tier: v }), () => setItem({ ...item, tier: item.tier }), () => updateItem(item.id, { tier: v })); };
  const setScore = (v: number | null) => { setPreview(undefined); if (firstLog) { ratePast({ score: v }); return; } if (rewatchNow) { saveRun({ run_score: v }); return; } syncFresh({ score: v }); const was = item.score; optimistic(() => setItem({ ...item, score: v }), () => setItem({ ...item, score: was }), () => updateItem(item.id, { score: v })); };
  const rewOn = currentLog ? currentLog.rewatch : !!item.rewatch;
  const optimistic = (apply: () => void, revert: () => void, save: () => Promise<void>) => {
    apply();
    save().then(() => onChanged()).catch(() => { revert(); setError('Couldn’t save. Try again.'); });
  };
  const toggleRew = () => {
    if (currentLog) { const l = currentLog, v = !l.rewatch; optimistic(() => setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, rewatch: v } : x))), () => setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, rewatch: !v } : x))), () => updateLog(l.id, { rewatch: v })); }
    else { const v = !item.rewatch; optimistic(() => setItem({ ...item, rewatch: v }), () => setItem({ ...item, rewatch: !v }), () => updateItem(item.id, { rewatch: v })); }
  };
  const toggleNext = () => { const v = !item.up_next; optimistic(() => setItem({ ...item, up_next: v }), () => setItem({ ...item, up_next: !v }), () => updateItem(item.id, { up_next: v, position: topPos })); };
  const coveredSet = coveredSeasons(t, logs);
  const coveredOrSeen = (n: number) => {
    if (coveredSet.has(n)) return true;
    const aired = (eps.find((e) => e.season === n)?.episodes ?? []).filter((e) => e.air_date && e.air_date <= today);
    return aired.length > 0 && aired.every((e) => marks.some((m) => m.season === n && m.episode === e.n));
  };
  const cancelPlan = guard(async () => { await updateItem(item.id, { status: 'done', rewatch: false, up_next: false }); });
  const doneScope = (list: number[] | null) => guard(async () => {
    const kind = scopeFor; setScopeFor('');
    const planPatch = { plan_seasons: list, plan_from: list ? list[0] : null, plan_to: list ? list[list.length - 1] : null };
    if (kind === 'plan') await updateItem(item.id, planPatch);
    else {
      // a new viewing starts with a clean "My take": a rating left from an earlier rewatch doesn't carry over
      const ov = { ...((item.overrides as Record<string, unknown>) ?? {}) }; const stale = 'run_tier' in ov || 'run_score' in ov; delete ov.run_tier; delete ov.run_score;
      await updateItem(item.id, { status: 'backlog', ...planPatch, run_started_at: new Date().toISOString(), rewatch: kind === 'rewatch', position: topPos, up_next: false, ...(stale ? { overrides: ov } : {}) } as never);
    }
    setTakeOpen(false);
  })();
  const send = async (text: string) => {
    const q = text.trim(); if (!q) return; setDraft('');
    setChat((c) => c.concat([{ id: 'u' + Date.now(), role: 'user', content: q, created_at: '' }, { id: 'p' + Date.now(), role: 'model', content: 'Thinking…', created_at: '', pending: true }]));
    try { await askAi(item.id, q); setChat(await loadChat(item.id)); } catch (e) { setChat((c) => c.map((m) => (m.pending ? { ...m, pending: false, content: 'Couldn’t get an answer: ' + ((e as Error).message || 'try again in a moment.') } : m))); }
  };

  const data = (item.title.data ?? {}) as any;
  const facts = ([['Network', data.network ?? ''], ['Status', data.status ?? ''], ['Seasons', String(seasons.length)], ['Episodes', data.number_of_episodes ? String(data.number_of_episodes) : ''],
    ['Episode runtime', t.runtime ? t.runtime + ' min' : ''], ['Created by', t.directors.join(', ')], ['Country', shortCountries(data.countries)], ['Language', (data.language ?? '').toUpperCase()]] as [string, string][]).filter(([, v]) => v);
  const cast = ((data.cast ?? []) as { name: string }[]).slice(0, 4).map((c) => c.name);
  const imdbUrl = t.imdb_id ? 'https://www.imdb.com/title/' + t.imdb_id + '/' : 'https://www.imdb.com/find/?q=' + encodeURIComponent(t.title);
  // straight to the show's Metacritic page: /tv/<slug>/ (e.g. /tv/its-always-sunny-in-philadelphia/)
  const mcSlug = t.title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const mcUrl = ((t.data as { mc_url?: string | null } | null)?.mc_url) || metacriticSearch(t.title, 'tv');
  void mcSlug;
  const tileMC = (kind: 'metascore' | 'imdb_rating') => {
    const v = t[kind]; const c = kind === 'metascore' ? metascoreColor(v) : imdbColor(v); const label = kind === 'metascore' ? 'Metascore' : 'IMDb';
    const sq = <span className="sq" style={{ background: c ?? 'var(--surface2)', color: c ? '#17161A' : 'var(--muted)' }}>{v ?? '—'}</span>;
    return v === null || v === undefined
      ? <button className="tile3" onClick={() => setQuick(kind)} aria-label={'Add ' + label}>{sq}<span className="muted small">Add {label} ✎</span></button>
      : <a className="tile3" href={kind === 'metascore' ? mcUrl : imdbUrl} target="_blank" rel="noopener">{sq}<span className="muted small">{label} {EXT}</span></a>;
  };
  const maxLogged = Math.max(0, ...logs.map((l) => { const ls = logSeasons(l); return ls ? Math.max(...ls) : seasons.length; }));
  // One state per show (same as the lists): it decides the status line and its actions
  const st = showState(item, t, logs, isPlaying ? p : null, today);
  const stSeasons = st.seasons.length ? st.seasons : plan;
  const stAir = st.seasons.length ? seasonAir(t, st.seasons[0]) : null;
  const act = (fn: () => Promise<unknown>) => { guard(async () => { await fn(); })(); };
  const pill = (() => {
    const ss = shownState(st.state, !!item.up_next);
    if (ss === 'backlog' && !(item.overrides as { shelved?: boolean } | null)?.shelved) { const ms = movieState(item, t, null); if (ms === 'outNow') return { k: 'outNow', label: 'Out now' }; if (ms === 'comingSoon') return { k: 'comingSoon', label: 'Coming soon' }; }
    return { k: ss, label: STATE_LABEL[ss] };
  })();
  // during a rewatch only marks made in this rewatch count
  const runFrom = item?.rewatch && item?.run_started_at ? item.run_started_at : null;
  // Up next is for something you can start: Backlog (also a planned rewatch), a new season out — not a show you've finished
  // and nothing new is coming for (to watch it again: Rewatch puts it in Backlog). Already pinned → stays, so it can be unpinned.
  const canPin = !isPlaying && st.state !== 'dropped' && (item.up_next || !['finished', 'upToDate', 'caughtUp'].includes(st.state) || (item.status === 'backlog'));
  const unwatchedAired = epsView.flatMap((se) => se.episodes.filter((e) => e.air_date && e.air_date <= todayIso() && !marks.some((m) => m.season === (e.s ?? se.season) && m.episode === e.n && (!runFrom || m.watched_at >= runFrom))).map((e) => ({ season: e.s ?? se.season, episode: e.n })));
  // nothing has aired yet (a show that premieres later) → nothing to start
  const anyAired = eps.some((se) => se.episodes.some((e) => e.air_date && e.air_date <= todayIso())) || (!!t.release_date && t.release_date <= todayIso() && !eps.length);
  const canStart = (st.state === 'backlog' || st.state === 'newSeason' || st.state === 'lastChance') && anyAired;
  // what the floating bar at the bottom offers: the next episode while watching, Start when there's something to start
  const barKind: 'episode' | 'start' | null = isPlaying && p.nextEp ? 'episode' : canStart ? 'start' : null;
  const canDrop = st.state !== 'dropped' && st.state !== 'finished';
  /** Progress ring → open Seasons, unfold the current season and scroll to it */
  const goToCurrentSeason = () => {
    const n = p.nextEp?.season ?? p.nextFuture?.season ?? (plan ? plan[plan.length - 1] : seasons[seasons.length - 1]?.n);
    if (n == null) return;
    setSeasonsOpen(true); setOpenS((o) => ({ ...o, [n]: true }));
    window.setTimeout(() => document.getElementById('season-' + n)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };
  const statusSub = (() => {
    switch (st.state) {
      case 'progress': return (item.rewatch ? 'Rewatching ' : 'Watching ') + planLabel;
      case 'newSeason': return seasonsName(st.seasons) + ' is out' + (stAir ? ' · premiered on ' + longDate(stAir) : '');
      case 'lastChance': return seasonsName(st.seasons) + ' not watched yet · show has ended';
      case 'caughtUp': return isPlaying ? (p.onBreak ? 'On a break' + (p.nextFuture?.air_date ? ' · back on ' + longDate(p.nextFuture.air_date) : '') : p.nextFuture ? 'Next: ' + epLabel(p.nextFuture) + (p.nextFuture.air_date ? ' on ' + longDate(p.nextFuture.air_date) : '') : 'Waiting for new episodes') : seasonsName(st.seasons) + (stAir ? ' premieres on ' + longDate(stAir) : ' announced');
      case 'upToDate': return 'All watched · no new season announced yet';
      case 'backlog': return (item.rewatch ? 'Rewatch · ' : '') + planLabel;
      case 'dropped': return 'Hidden from your lists · search still finds it';
      default: return 'Ended · everything watched';
    }
  })();
  const moreSeasons = seasons.filter((s) => s.n > maxLogged).length > 0;

  return (
    <div className={'card-screen' + (enterFrom ? ' enter-' + enterFrom : '')} {...swipe}>
      <div ref={swipeEl} className="card-swipe">
      <div className="hero">
        {t.backdrop_url && <img src={t.backdrop_url} alt="" />}
        <div className="hero-shade" />
        <button className="hero-btn left" aria-label="Back" onClick={onClose}><IconBack /></button>
        <button className="hero-btn right" aria-label="Edit details" onClick={() => setEditOpen(true)}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
        </button>
        <div className="hero-text">
          <h2>{t.title}</h2>
          <div className="row">{[showYears(t), seasons.length ? seasons.length + (seasons.length === 1 ? ' season' : ' seasons') + (data.number_of_episodes ? ' · ' + data.number_of_episodes + ' ep.' : '') : ''].filter(Boolean).map((c) => <span key={c} className="hero-chip">{c}</span>)}</div>
          {(data.network || data.status) && <span className="hero-sub">{[data.network, data.status].filter(Boolean).join(' · ')}</span>}
          {origTr && <span className="hero-tier" style={{ background: origTr.color, color: '#17161A' }}>{origTr.label}</span>}
        </div>
      </div>

      <div className="card-body">
        {error && <p className="error" role="alert">{error}</p>}
        {isPlaying && p.nextEp && (
          <div className="next-ep card">
            <span className="stack-sm grow"><span className="muted small upper">Next episode</span><strong>{epLabel(p.nextEp)} — {p.nextEp.name}{p.nextEp.runtime ? <span className="muted normal"> · {epRuntime(p.nextEp.runtime)}</span> : null}</strong></span>
            <button className="btn primary sm" onClick={() => applyMarks([{ season: p.nextEp!.season, episode: p.nextEp!.episode }], true)}>✓ Watched</button>
          </div>
        )}

        {t.overview && <Overview text={t.overview} />}

        <div className="tiles3">
          {tileMC('metascore')}
          {tileMC('imdb_rating')}
          {isPlaying
            ? <button className="tile3" onClick={goToCurrentSeason} aria-label="Show the current season"><ProgressRing pct={p.pct} text={p.pct + '%'} /><span className="muted small">Progress</span></button>
            : <button className="tile3" onClick={() => setTakeOpen(true)} aria-label="Change my take"><ScoreRing value={tileScore} scale={scale} size={48} fontSize={17} /><span className="muted small">My score</span></button>}
        </div>


        {/* State card: where the show is + what you can do with that state */}
        {(() => {
          const firstOf = (n: number | undefined) => { if (n == null) return null; const e = (eps.find((x) => x.season === n)?.episodes ?? [])[0]; return e ? { season: n, episode: e.n, name: e.name } : null; };
          const up = canStart ? firstOf(stSeasons?.[0] ?? seasons[0]?.n) : null;
          const upLine = up ? 'Up first: ' + epLabel(up) + ' — ' + up.name : '';
          const title = st.state === 'progress' ? 'Watching ' + planLabel.split(' · ')[0]
            : st.state === 'backlog' ? (plan ? planLabel.split(' · ')[0] : 'Full series · ' + seasons.length + (seasons.length === 1 ? ' season' : ' seasons'))
            : st.state === 'newSeason' ? seasonsName(st.seasons) + ' is out'
            : st.state === 'lastChance' ? seasonsName(st.seasons) + ' left to watch'
            : st.state === 'caughtUp' ? (isPlaying ? 'Waiting for new episodes' : 'Waiting for ' + seasonsName(st.seasons))
            : st.state === 'upToDate' ? 'All caught up' : st.state === 'dropped' ? 'You dropped this show' : 'Finished';
          const sub = st.state === 'progress' ? (item.started_on ? 'Started on ' + longDate(item.started_on) : '')
            : st.state === 'backlog' ? upLine
            : st.state === 'newSeason' ? [stAir ? 'Premiered on ' + longDate(stAir) : '', upLine].filter(Boolean).join(' · ')
            : st.state === 'lastChance' ? ['The show has ended', upLine].filter(Boolean).join(' · ')
            : statusSub;
          const firstTr = tierOf(firstLog?.tier ?? null);
          const latestDone = !!pastRun && runs.filter((r) => !r.current).slice(-1)[0]?.key === pastRun.key;   // the last finished viewing: its rating is the show's
          const tabs = hasTabs && (
            <div className="run-tabs" role="tablist" aria-label="Viewings">
              {(() => {
                const vis = runs.length <= 2 ? runs.map((_, i) => i) : [runs.length - 2, runs.length - 1];
                if (selIdx >= 0 && !vis.includes(selIdx)) vis.unshift(selIdx);
                const earlier = runs.map((_, i) => i).filter((i) => !vis.includes(i));
                const tierOfRun = (r: (typeof runs)[number]) => tierOf(r.current ? runOv.run_tier ?? null : r.logs.filter((x) => !x.dropped).slice(-1)[0]?.tier ?? null);
                return <>
                  {earlier.length > 0 && <button className="more-chip" aria-expanded={earlierOpen} onClick={() => setEarlierOpen(!earlierOpen)}>{earlierOpen ? 'Hide earlier' : '+' + earlier.length + ' earlier'}</button>}
                  {vis.map((i) => { const r = runs[i], on = i === selIdx; return (
                    <button key={r.key} role="tab" aria-selected={on} className={on ? 'on' : ''} onClick={() => setRunTab(i === stateRunIdx ? 'now' : r.key)}>{r.label}</button>); })}
                  {earlierOpen && earlier.length > 0 && <div className="earlier-list">{earlier.map((i) => { const r = runs[i], et = tierOfRun(r); return (
                    <button key={r.key} onClick={() => { setRunTab(i === stateRunIdx ? 'now' : r.key); setEarlierOpen(false); }}><span className="grow">{r.label}</span>
                      {et && <span className="pill" style={{ background: et.color, color: '#17161A' }}>{et.label}</span>}</button>); })}</div>}
                </>;
              })()}
            </div>
          );
          return (
            <>
            {tabs}
            <section id="my-take" className={'card state-card' + (statusPress.pressed ? ' pressed' : '')} data-state={shownState(st.state, !!item.up_next)}>
              {/* tap the top part to show / hide the extra options at the bottom */}
              <button className="state-head" aria-expanded={takeOpen} {...statusPress.bind} onClick={() => { setTakeOpen(!takeOpen); setConfirmDrop(false); }}>
                {firstLog ? <span className="state-head-text">
                  <span className="state-pill" data-state="finished">Watched</span>
                  <span className="state-title">Finished on {longDate(firstLog.watched_at)}</span>
                  <span className="small muted">{pastRun!.logs.filter((l) => !l.dropped).map((l) => scopeShort(l)).join(' · ')}</span>
                </span> : <span className="state-head-text">
                  <span className="state-pill" data-state={pill.k}>{pill.label}</span>
                  <span className="state-title">{title}</span>
                  {sub && <span className="small muted">{sub}</span>}
                </span>}
                <ChevBtn open={takeOpen} />
              </button>
              {takeOpen && !firstLog && (isBack || isPlaying) && (
                <button className="plan-link" onClick={() => setScopeFor('plan')}>
                  <span className="li-icon" aria-hidden="true">{Ico.seasons}</span><span className="grow">{planLabel.split(' · ')[0]}</span><span className="muted small">Change ›</span>
                </button>
              )}
              {/* main buttons: Start watching / Up next; "Finished" only in the unfolded card, right under the plan (fewer accidental taps) */}
              {firstLog ? null : confirmAll ? (
                <div className="state-actions confirm-all">
                  <span className="small grow">Finished? This marks all {unwatchedAired.length} aired {unwatchedAired.length === 1 ? 'episode' : 'episodes'} as watched.</span>
                  <button className="btn" onClick={() => setConfirmAll(false)}>Cancel</button>
                  <button className="btn primary" onClick={() => { setConfirmAll(false); applyMarks(unwatchedAired, true); }}>{Ico.check}Mark all</button>
                </div>
              ) : (canStart || canPin) && (
                <div className="state-actions">
                  {canStart && <button className="btn primary" onClick={() => act(() => startWatching(item, (() => { const f = (stSeasons ?? []).filter((n) => { const a = seasons.find((x) => x.n === n)?.air_date; return !!a && a <= today; }); return f.length ? f : null; })()))}>{Ico.play}Start watching</button>}
                  {canPin && <button className={'btn' + (item.up_next ? ' pin-on' : '')} aria-pressed={item.up_next} onClick={toggleNext}>{Ico.pin}{item.up_next ? 'Up next ✓' : 'Up next'}</button>}
                </div>
              )}

          {/* My take lives in the same card: folded = one line with your rating, unfolded = rating, score, rewatch, date */}
          <div className="take-divider" />
          {!takeOpen ? (
            <button className="take-line" {...statusPress.bind} onClick={() => setTakeOpen(true)} aria-expanded="false">
              <span className="take-line-label">My take</span>
              {!ready ? null : tr ? <span className="pill" style={{ background: tr.color, color: '#17161A' }}>{tr.label}</span>
                : isDone || firstLog ? <span className="pill" style={{ background: 'var(--surface2)', color: 'var(--ink)' }}>Not rated</span>
                : <span className="pill" style={{ background: 'var(--surface2)', color: 'var(--muted)' }}>{isPlaying ? 'Watching' : planned ? (item.rewatch ? 'Rewatch · Backlog' : 'Next seasons · Backlog') : 'Not watched yet'}</span>}
              {rewOn && <span className="rew-icon" role="img" aria-label="Rewatch">{EYE_PLUS}</span>}
              {score !== null && <ScoreRing value={score} scale={scale} size={30} fontSize={11} />}
            </button>
          ) : (
            <div className="take-body">
              <span className="take-line-label">My take</span>
              {justFinished && <span className="just-finished">Just finished · rate it</span>}
              <span className="muted small">{firstLog ? 'Your overall rating of this viewing. Its seasons are rated in Seasons.' : rewatchNow ? 'Your overall rating of this rewatch — the earlier ones keep theirs.' : 'Your overall rating of the show. Seasons are rated in Seasons.'}</span>
              <RatingTiles value={takeTier} onPick={(v) => pickTier(v ?? takeTier ?? '')} />
              <ScoreStepper value={score} scale={scale} onChange={(v) => setScore(v)} />
              <div className="list-group">
                {currentLog && <ListRow icon={Ico.date} label="Finished on"><DateField label="Finished on" value={localDay(currentLog.watched_at)} onChange={(d) => { const l = currentLog, at = withLocalDay(l.watched_at, d); setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, watched_at: at } : x))); guard(async () => { await updateLog(l.id, { watched_at: at }); })(); }} /></ListRow>}
                <ListRow icon={Ico.rewatch} label="Rewatch" onClick={toggleRew}><span className={'switch' + (rewOn ? ' on-green' : '')}><span /></span></ListRow>
              </div>
              {/* friends see everything except titles you lock */}
              <div className="list-group">
                <ListRow icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>} label="Only me"
                  onClick={() => { const v = !(item as { private?: boolean }).private; setItem({ ...item, private: v } as never); updateItem(item.id, { private: v } as never).catch(() => undefined); }}>
                  <span className="muted small">{(item as { private?: boolean }).private ? 'hidden from friends' : ''}</span><span className={'switch' + ((item as { private?: boolean }).private ? ' on-green' : '')}><span /></span>
                </ListRow>
              </div>
            </div>
          )}
              {takeOpen && !firstLog && (confirmDrop ? (
                <div className="quiet-row"><span className="small grow">Drop {t.title}? It disappears from your lists; entries stay in Watched.</span>
                  <button className="link" onClick={() => setConfirmDrop(false)}>Cancel</button><button className="link danger" onClick={() => { setConfirmDrop(false); act(() => dropShow(item)); }}>Drop</button></div>
              ) : (
<div className="take-actions">
                  {/* what you do with this viewing: Finished · Backlog · Drop ("Watched before" lives in Viewings) */}
                  {isPlaying && unwatchedAired.length > 0 && <button className="btn round primary wide" onClick={() => { setConfirmAll(true); document.getElementById('my-take')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{Ico.check}Finished</button>}
                  {isBack && pill.k === 'outNow' && <button className="btn round" onClick={() => act(() => updateItem(item.id, { overrides: { ...(item.overrides ?? {}), shelved: true } } as never))}>Backlog</button>}
                  {!isBack && st.state !== 'dropped' && st.state !== 'finished' && st.state !== 'upToDate' && <button className="btn round" onClick={() => act(() => moveToBacklog(item, stSeasons, topPos))}>Backlog</button>}
                  {st.state === 'dropped' && <button className="btn round" onClick={() => act(() => bringBack(item, logs.length > 0, topPos))}>Bring back</button>}
                  {canDrop && <button className="btn round drop" onClick={() => setConfirmDrop(true)}>Drop</button>}
                </div>
              ))}
            </section>
            </>
          );
        })()}


        <section className="stack-sm">
          {/* Looks like the other tappable cards (My take): a card with a summary and a round chevron */}
          <button className={'card seasons-summary' + (seasonsPress.pressed ? ' pressed' : '')} aria-expanded={seasonsOpen} {...seasonsPress.bind} onClick={() => setSeasonsOpen(!seasonsOpen)}>
            <span className="stack-sm grow">
              <span className="row nowrap"><span className="h2">Seasons</span><span className="muted small">{seasons.filter((x) => coveredOrSeen(x.n)).length} of {seasons.length} watched</span></span>
              <span className="season-segs" aria-hidden="true">{seasons.map((x) => <span key={x.n} className={coveredOrSeen(x.n) ? 'on' : (x.air_date && x.air_date <= today ? '' : 'future')} />)}</span>
            </span>
            <span className={'chev-btn' + (seasonsOpen ? ' open' : '')} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg></span>
          </button>
          {seasonsOpen && <>
          {seasons.length === 0 && <p className="muted small">Loading seasons…</p>}
          {seasons.map((s) => {
            const list = epsView.find((x) => x.season === s.n)?.episodes ?? [];
            const aired = list.filter((e) => e.air_date && e.air_date <= today).length;
            const seen = list.filter((e) => seenIn(e.s ?? s.n, e.n)).length;
            const upcoming = list.length - aired;
            const rating = ratingsTab.find((r) => r.season === s.n);
            const rt = tierOf(rating?.tier ?? null);
            const inPlan = !plan || plan.includes(s.n);
            const open = !!openS[s.n];
            const allSeen = aired > 0 && seen === aired;
            const finished = allSeen && upcoming === 0;   // a season still airing isn't "Finished", however caught up you are
            const lastAt = pastRun ? (firstCovers(s.n) ? firstLog?.watched_at ?? null : marks.filter((m) => m.season === s.n && inRun(m.watched_at, runs, selIdx)).map((m) => m.watched_at).sort().pop() ?? null)
              : marks.filter((m) => m.season === s.n && runSeen(m.season, m.episode)).map((m) => m.watched_at).sort().pop() ?? null;
            return (
              <div key={s.n} id={'season-' + s.n} className={'season-card' + (inPlan || onFirst ? '' : ' out') + (onFirst ? ' readonly' : '')}>
                <button className="season-head" aria-expanded={open} onClick={() => setOpenS({ ...openS, [s.n]: !open })}>
                  <span className="stack-sm grow">
                    <span className="row nowrap"><strong>Season {s.n}</strong>{rt && <span className="pill" style={{ background: rt.color, color: '#17161A' }}>{rt.label}</span>}</span>
                    <span className="muted small">{seen}/{aired}{upcoming ? ' · ' + upcoming + ' upcoming' : ''}{s.air_date ? ' · ' + s.air_date.slice(0, 4) : ''}</span>
                    {lastAt && (finished ? <span className="finished-pill"><svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>Finished {longDate(lastAt)}</span> : <span className="small muted">Last watched {longDate(lastAt)}</span>)}
                    {!finished && <span className="mini-bar season"><span style={{ width: (list.length ? (seen / list.length) * 100 : 0) + '%' }} /></span>}
                  </span>
                  <ScoreRing value={rating?.score ?? null} scale={scale} size={32} fontSize={12} label={'Season ' + s.n + ' score'} />
                  <ChevBtn open={open} size={30} />
                </button>
                {open && (
                  <div className="season-body">
                    <div className="row between"><span className="muted small">{rating ? 'Rated on ' + longDate(rating.rated_at) : 'Not rated yet'}</span>
                      {aired > 0 && !onFirst && <button className="btn sm" onClick={() => applyMarks(list.filter((e) => e.air_date && e.air_date <= today && (allSeen || !runSeen(e.s ?? s.n, e.n))).map((e) => ({ season: e.s ?? s.n, episode: e.n })), !allSeen)}>{allSeen ? 'Unmark all' : 'Mark season watched'}</button>}</div>
                    {rateFocus === s.n && <span className="just-finished">Season {s.n} finished · rate it</span>}
                    {onFirst && !firstCovers(s.n) && !marks.some((m) => m.season === s.n && inRun(m.watched_at, runs, selIdx)) ? <span className="muted small">Not in this watch — nothing to rate here.</span> : <>
                    <div id={'season-rate-' + s.n} className={rateFocus === s.n ? 'rate-focus' : undefined}><RatingTiles label={'Season ' + s.n + ' rating'} value={rating?.tier ?? null} onPick={(v) => { setRatings((r) => { const o = r.filter((x) => !(x.season === s.n && sameRun(x.run_key, tabKey))); return o.concat([{ library_id: item.id, season: s.n, tier: v, score: rating?.score ?? null, rated_at: today, run_key: tabKey }]); }); guard(async () => { await rateSeason(s.n, { tier: v }); })(); }} /></div>
                    <div className="score-row">
                      <ScoreStepper size="sm" label="Season score" value={rating?.score ?? null} scale={scale} onChange={(sc) => { setRatings((r) => { const o = r.filter((x) => !(x.season === s.n && sameRun(x.run_key, tabKey))); return o.concat([{ library_id: item.id, season: s.n, tier: rating?.tier ?? null, score: sc, rated_at: today, run_key: tabKey }]); }); void rateSeason(s.n, { score: sc }).catch(() => setError('Couldn’t save. Try again.')); }} /></div></>}
                    <div className="ep-list">
                      {list.length === 0 && <span className="muted small">{ready ? 'No episodes announced yet.' : 'Loading episodes…'}</span>}
                      {list.map((e) => {
                        const es = e.s ?? s.n;   // a picked special keeps its own season 0
                        const future = !e.air_date || e.air_date > today, on = runSeen(es, e.n), before = !on && seenBefore(es, e.n);
                        return (
                          <button key={es + ':' + e.n} className={'ep-row' + (on ? ' on' : '') + (future ? ' future' : '') + (es === 0 ? ' special' : '')} disabled={future} aria-pressed={on}
                            {...(future ? {} : epPress(es + ':' + e.n))} onClick={() => applyMarks([{ season: es, episode: e.n }], !on)}>
                            <span className={'ep-box' + (on ? ' on' : before ? ' before' : '')} aria-hidden="true">{(on || before) && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}</span>
                            <span className="ep-n">{es === 0 ? '★' : e.n}</span>
                            <span className="ep-name">{e.name}{e.runtime ? <span className="ep-rt"> · {epRuntime(e.runtime)}</span> : null}</span>
                            <span className={'ep-date' + (before ? ' before' : '')}>{future ? (e.air_date ? 'Airs ' + releaseText(e.air_date, null) : 'TBA') : (on || before) ? (before ? 'Seen ' : '') + releaseText(marks.find((m) => m.season === s.n && m.episode === e.n)?.watched_at ?? null, null) : releaseText(e.air_date, null)}</span>
                          </button>
                        );
                      })}
                      {list.length > 0 && <span className="muted tiny">Tip: press and hold an episode to mark everything up to it.</span>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {/* TMDB "season 0": folded; pick the specials that count — they move into the season they aired after */}
          {(() => {
            const sp = eps.find((x) => x.season === 0)?.episodes ?? [];
            if (!sp.length) return null;
            const first = seasons[0]?.air_date ?? null, lastAir = eps.filter((x) => x.season > 0).flatMap((x) => x.episodes).map((e) => e.air_date).filter(Boolean).sort().pop() ?? null;
            const lastYear = lastAir ? String(Number(lastAir.slice(0, 4)) + 1) : null;
            // likely real specials: long enough and aired while the show ran (or the year after)
            const firstYear = first ? String(Number(first.slice(0, 4)) - 1) : null;   // lead-in specials (a year before season 1) count too
            const likely = (e: { runtime?: number | null; air_date: string | null }) => (e.runtime ?? 0) >= 20 && !!e.air_date && (!firstYear || e.air_date.slice(0, 4) >= firstYear) && (!lastYear || e.air_date.slice(0, 4) <= lastYear);
            const sorted = [...sp].sort((a, b) => Number(likely(b)) - Number(likely(a)) || (a.air_date ?? '').localeCompare(b.air_date ?? ''));
            const open = !!openS[0];
            const togglePick = (n: number) => guard(async () => {
              const next = picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n];
              const ov = { ...(item.overrides ?? {}), specials: next };
              setItem({ ...item, overrides: ov } as typeof item); await updateItem(item.id, { overrides: ov } as never);
            })();
            return (
              <div className="season-card specials">
                <button className="season-head" aria-expanded={open} onClick={() => setOpenS({ ...openS, 0: !open })}>
                  <span className="stack-sm grow"><strong>Specials</strong>
                    <span className="muted small">{sp.length} from TMDB{picked.length ? ' · ' + picked.length + ' in your viewing' : ' · pick the ones that count'}</span></span>
                  <ChevBtn open={open} size={30} />
                </button>
                {open && <div className="ep-list">
                  {sorted.map((e) => {
                    const on = picked.includes(e.n);
                    return (
                      <div key={e.n} className={'sp-row' + (likely(e) ? '' : ' extra')}>
                        <span className="grow stack-0"><span className="ep-name">{e.name}</span>
                          <span className="muted tiny">{[e.air_date ? longDate(e.air_date) : '', e.runtime ? epRuntime(e.runtime) : ''].filter(Boolean).join(' · ')}</span></span>
                        <button className={'btn sm' + (on ? ' pin-on' : '')} onClick={() => togglePick(e.n)}>{on ? '✓ In my viewing' : '+ Add'}</button>
                      </div>
                    );
                  })}
                </div>}
              </div>
            );
          })()}
          </>}
        </section>

        <section className="card stack">
          <span className="h2">Details</span>
          {t.genres.length > 0 && <div className="stack-sm"><span className="muted small">Genres</span><div className="row">{t.genres.map((g) => <span key={g} className="pill" style={{ background: 'var(--surface2)' }}>{g}</span>)}</div></div>}
          <div className="facts">{facts.map(([k, v]) => <div key={k}><span className="muted small">{k}</span><strong>{v}</strong></div>)}</div>
          {cast.length > 0 && <div className="stack-sm top-line"><span className="muted small">Starring</span><strong>{cast.join(', ')}</strong></div>}
        </section>

        <section className="card stack-sm viewings-card">
          <button className="viewings-head" aria-expanded={viewOpen} onClick={() => toggleViewings()}><span className="h2">Viewings <span className="count-badge">{logs.length}</span></span><span className="grow" /><ChevBtn open={viewOpen} size={30} /></button>
          {viewOpen && <>
          {/* Top row = where the show is right now (same words as the Watching sections). It's not a journal entry. */}
          {st.state !== 'finished' && (() => {
            const what: Record<string, string> = {
              progress: 'Now: ' + planLabel.split(' · ')[0],
              backlog: 'Planned: ' + planLabel.split(' · ')[0],
              newSeason: 'Next: ' + seasonsName(st.seasons),
              lastChance: 'Not watched: ' + seasonsName(st.seasons),
              caughtUp: isPlaying ? 'Now: ' + planLabel.split(' · ')[0] : 'Coming: ' + seasonsName(st.seasons),
              upToDate: 'All watched so far',
              dropped: 'You dropped this show'
            };
            return (
              <div className="view-row">
                <span className="grow small strong">{what[st.state]}</span>
                {item.rewatch && <span className="rew-icon" role="img" aria-label="Rewatch">{EYE_PLUS}</span>}
                <span className="state-pill" data-state={pill.k}>{pill.label}</span>
                {(isBack || isPlaying) && logs.length > 0 && <button className="del-x" aria-label="Cancel the plan" onClick={cancelPlan}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>}
              </div>
            );
          })()}
          {[...logs].sort((a, b) => (hasTabs ? runs.findIndex((r) => sameKey(r.key, b.run_key)) - runs.findIndex((r) => sameKey(r.key, a.run_key)) : 0) || b.watched_at.localeCompare(a.watched_at)).map((l, i, arr) => {
            // grouped by viewing when there's more than one: a header before the first entry of each
            const gi = hasTabs ? runs.findIndex((r) => sameKey(r.key, l.run_key)) : -1;
            if (hasTabs && runs.length > 2 && !vwAll && gi >= 0 && gi < runs.length - 2) {
              const firstHidden = !arr.slice(0, i).some((y) => { const yi = runs.findIndex((r) => sameKey(r.key, y.run_key)); return yi >= 0 && yi < runs.length - 2; });
              return firstHidden ? <button key="earlier" className="earlier-row" onClick={() => setVwAll(true)}>{runs.length - 2} earlier viewings ›</button> : null;
            }
            const head = hasTabs && (i === 0 || !sameKey(arr[i - 1].run_key, l.run_key)) && gi >= 0 ? runs[gi] : null;
            const headTier = head ? tierOf(head.current ? runOv.run_tier ?? null : head.logs.filter((x) => !x.dropped).slice(-1)[0]?.tier ?? null) : null;
            const headEl = head && <div className="view-group" key={'h' + head.key}><span className={'view-group-name' + (head.current ? ' now' : '')}>{head.label}</span><span className="view-group-line" />
              {headTier ? <span className="pill" style={{ background: headTier.color, color: '#17161A' }}>{headTier.label}</span> : <span className="muted tiny">not rated yet</span>}</div>;
            // one season → shows that season's rating; several seasons → the entry's own Overall rating
            const sn1 = singleOf(l), sr = sn1 != null ? ratings.find((r) => r.season === sn1) : undefined;
            const showTier = sn1 != null && sr ? sr.tier : l.tier, showScore = sn1 != null && sr ? sr.score : l.score;
            const x = tierOf(showTier);
            if (delView === l.id) return (
              <div key={l.id} className="view-row"><span className="grow small strong">Delete this entry?</span><button className="btn sm" onClick={() => setDelView(null)}>Cancel</button>
                <button className="btn sm danger-fill" onClick={guard(async () => { await deleteLog(l.id); if (logs.length === 1 && isDone) await updateItem(item.id, { status: p.anySeen ? 'playing' : 'backlog' }); setDelView(null); })}>Delete</button></div>
            );
            return (
              <div key={l.id} className={'view-wrap' + (hasTabs ? ' grouped' : '')}>
                {headEl}
                <div className="view-row">
                  <button className="view-date grow" aria-expanded={editLog === l.id} onClick={() => setEditLog(editLog === l.id ? null : l.id)}>
                    <span className="small strong">{scopeShort(l)} · {longDate(l.watched_at)} {i === 0 && !planned && <span className="accent-text normal">Latest</span>}</span>
                    {sn1 == null && <span className="muted tiny">Overall rating when you finished</span>}
                    <span className="muted tiny">{editLog === l.id ? 'Done' : 'Edit'}</span>
                  </button>
                  <button className={'rew-toggle' + (l.rewatch ? ' on' : '')} aria-pressed={l.rewatch} aria-label="Rewatch" onClick={() => toggleLogRewatch(l)}>{EYE_PLUS}</button>
                  {l.dropped ? <span className="pill" style={{ background: DROPPED_COLOR, color: '#fff' }}>Dropped</span> : x ? <span className="pill" style={{ background: x.color, color: '#17161A' }}>{x.label}</span> : <span className="pill" style={{ background: 'var(--surface2)', color: 'var(--muted)' }}>Not rated</span>}
                  <ScoreRing value={showScore} scale={scale} size={32} fontSize={12} />
                  <button className="del-x" aria-label="Delete this entry" onClick={() => setDelView(l.id)}><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                </div>
                {editLog === l.id && (
                  <div className="view-edit">
                    <div className="score-row"><span className="small strong">Covers</span><span className="grow small">{scopeShort(l)}</span><button className="btn sm" onClick={() => setScopeLog(l)}>Change</button></div>
                    <><RatingTiles value={l.tier} onPick={(v) => { setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, tier: v } : x))); guard(async () => { await setLogRating(l, { tier: v }); })(); }} />
                    <div className="score-row">
                      <ScoreStepper size="sm" label="Score" value={l.score} scale={scale} onChange={(st) => { setLogs((ls) => ls.map((y) => (y.id === l.id ? { ...y, score: st } : y))); setLogRating(l, { score: st }).then(onChanged); }} /></div></>
                    <div className="score-row"><label htmlFor={'vd-' + l.id} className="small strong">Finished on</label>
                      <DateField id={'vd-' + l.id} label="Finished on" value={localDay(l.watched_at)} onChange={(d) => { const at = withLocalDay(l.watched_at, d); setLogs((ls) => ls.map((x) => (x.id === l.id ? { ...x, watched_at: at } : x))); guard(async () => { await updateLog(l.id, { watched_at: at }); })(); }} /></div>
                  </div>
                )}
              </div>
            );
          })}

          <div className="take-actions viewings-actions">
            {!(t.release_date && t.release_date > today) && <button className="btn round" onClick={() => { setPastMode('past'); setPastStep('seasons'); }}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg>Watched before</button>}
            {isDone && <button className="btn round" onClick={() => setScopeFor('rewatch')}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12V9a3 3 0 0 1 3-3h13l-3-3M20 12v3a3 3 0 0 1-3 3H4l3 3" /></svg>Rewatch</button>}
          </div>
          </>}
        </section>


        <FriendsOnTitle titleId={item.title_id} kind={'tv'} myScale={settings.scale ?? 5} />
        <section className={'card ai' + (aiPress.pressed ? ' pressed' : '')}>
          <button className="ai-head" {...aiPress.bind} onClick={() => setAiOpen(!aiOpen)} aria-expanded={aiOpen}>
            <span className="accent-text" aria-hidden="true">✦</span><span className="h2">Ask AI</span>
            <span className="muted small ellipsis grow">{chat.length ? `${chat.filter((m) => m.role === 'user').length} questions · ${chat[chat.length - 1].content}` : 'Recaps, trivia, what to watch next'}</span>
            <ChevBtn open={aiOpen} />
          </button>
          {aiOpen && (
            <div className="stack">
              <div className="chat-log" role="log" aria-live="polite">
                {chat.length === 0 && <span className="muted small chat-empty">Ask anything about {t.title}.</span>}
                {chat.slice().reverse().map((m) => <div key={m.id} className={'bubble ' + m.role + (m.pending ? ' pending' : '')}>{m.content}</div>)}
              </div>
              <div className="chips scroll">{CHIPS.map((c) => <button key={c} className="chip" onClick={() => send(c)}>{c}</button>)}</div>
              <div className="row nowrap">
                <label htmlFor="ai" className="sr">Ask about this show</label>
                <input id="ai" className="chat-input" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(draft); } }} placeholder="Ask about this show…" />
                <button className="send" aria-label="Send" onClick={() => send(draft)}>→</button>
              </div>
            </div>
          )}
        </section>
      </div>
      </div>

      {scopeFor && <ScopeSheet t={t} title={scopeFor === 'plan' ? 'What are you watching?' : scopeFor === 'rewatch' ? 'Rewatch which seasons?' : 'Watch more seasons'}
        confirm={scopeFor === 'plan' ? 'Save' : 'Add to Backlog'}
        initial={scopeFor === 'plan' ? plan : scopeFor === 'more' ? seasons.filter((x) => x.n > maxLogged).map((x) => x.n) : null}
        upcoming={(scopeFor === 'plan' && item.status === 'backlog') || scopeFor === 'more'}
        onCancel={() => setScopeFor('')} onDone={doneScope} />}
      {scopeLog && <ScopeSheet t={t} title="What does this entry cover?" confirm="Save" initial={logSeasons(scopeLog)}
        onCancel={() => setScopeLog(null)} onDone={(list) => { const l = scopeLog; setScopeLog(null); guard(async () => { await updateLog(l.id, logScope(list) as Partial<ItemLog>); })(); }} />}
      {pastStep === 'seasons' && <ScopeSheet t={t} title={pastMode === 'now' ? 'Which seasons did you finish?' : 'Which seasons did you watch?'} confirm="Next"
        initial={pastMode === 'now' ? (plan ?? seasons.filter((x) => !coveredOrSeen(x.n) && !!x.air_date && x.air_date <= today).map((x) => x.n)) : null}
        onCancel={() => setPastStep('')} onDone={(list) => { setPastSeasons(list); setPastStep('details'); }} />}
      {pastStep === 'details' && <PastSheet t={t} seasons={pastSeasons} eps={eps} scale={scale} now={pastMode === 'now'} initTier={pastMode === 'now' && rewatchNow ? runOv.run_tier ?? null : null} initScore={pastMode === 'now' && rewatchNow ? runOv.run_score ?? null : null} onCancel={() => setPastStep('')}
        onSave={(at, tier, sc) => { setPastStep(''); guard(async () => {
          const list = pastSeasons ?? seasons.map((x) => x.n);
          const asRewatch = pastMode === 'now' && rewatchNow;   // "I finished it just now" while rewatching → this rewatch's entry
          await insertLog(item.id, { ...logScope(pastSeasons), watched_at: at, tier, score: sc, rewatch: asRewatch } as Partial<ItemLog>);
          // each season counts as finished when its last episode aired (no later than the date you gave); "finished just now" → that date
          for (const e of eps.filter((x) => list.includes(x.season))) {
            const out = e.episodes.filter((x) => x.air_date && x.air_date <= today);
            if (!out.length) continue;
            const last = out.map((x) => x.air_date!).sort().pop()!;
            const when = pastMode === 'now' || last + 'T12:00:00Z' > at ? at : last + 'T12:00:00Z';
            await addMarksAt(item.id, out.map((x) => ({ season: e.season, episode: x.n })), when);
          }
          // the rating is for the show as a whole (My take); seasons are rated one by one afterwards
          const latest = !logs.some((l) => l.watched_at > at);
          const ovRest = { ...((item.overrides as Record<string, unknown>) ?? {}) }; const hadRun = 'run_tier' in ovRest || 'run_score' in ovRest; delete ovRest.run_tier; delete ovRest.run_score;
          if (item.status !== 'dropped') await updateItem(item.id, { status: 'done', up_next: false, rewatch: false, plan_seasons: null, plan_from: null, plan_to: null, ...(latest && (tier || sc != null) ? { tier, score: sc } : {}), ...(asRewatch && hadRun ? { overrides: ovRest } : {}) } as never);
          // …then straight to rating the first season
          const first = [...list].sort((a, b) => a - b)[0];
          if (first != null) {
            setSeasonsOpen(true); setOpenS((o) => ({ ...o, [first]: true })); setRateFocus(first);
            window.setTimeout(() => document.getElementById('season-rate-' + first)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 400);
            window.setTimeout(() => setRateFocus(null), 3000);
          }
          const nowCovered = new Set([...coveredSet, ...list]);
          // ask "what now?" only if a season you haven't watched is already out (one not out yet just waits — it'll be "New season out")
          if (seasons.some((x) => !nowCovered.has(x.n) && !!x.air_date && x.air_date <= today)) setWhatNow(true);
        })(); }} />}


      {whatNow && (
        <div className="sheet-wrap">
          <button className="sheet-scrim" aria-label="Close" onClick={() => setWhatNow(false)} />
          <div className="sheet" role="dialog" aria-label="What now?">
            <div className="stack-sm"><strong className="sheet-title">What now?</strong><span className="muted small">There are seasons you haven’t watched yet.</span></div>
            <div className="choice-buttons">
              {/* Later: it stays in Watched; the seasons left show up by themselves in Last chance / New season out */}
              <button className="choice primary" onClick={() => setWhatNow(false)}><strong>Later</strong><span>{isEnded(t) ? 'The rest waits in Watching › Last chance' : 'The rest waits in Watching › New season out'}</span></button>
              <button className="choice" onClick={() => { setWhatNow(false); guard(async () => { await startWatching(item, seasons.filter((x) => !coveredOrSeen(x.n) && !!x.air_date && x.air_date <= today).map((x) => x.n)); })(); }}><strong>Watch them now</strong><span>Watching › In progress, from the next season</span></button>
              <button className="choice" onClick={() => { setWhatNow(false); guard(async () => { await dropShow(item); })(); }}><strong>Drop it</strong><span>Not for me — no reminders; what you watched stays in your journal</span></button>
            </div>
          </div>
        </div>
      )}
      {quick && <QuickNumber media="tv" kind={quick} title={t.title} titleRow={item.title} item={item} onClose={() => setQuick(null)} onSaved={async () => { setQuick(null); await changed(); }} />}
      {editOpen && <EditDetails kind="tv" item={item} onClose={() => setEditOpen(false)} onSaved={async () => { setEditOpen(false); await changed(); }} onRefreshed={() => { changed(); }} onDeleted={async () => { await removeFromLibrary(item.id); onChanged(); onClose(); }} />}
    </div>
  );
}

/** Second step of "Add past": when (roughly) and how it was. Default date = when the last chosen season finished airing. */
function PastSheet({ t, seasons, eps, scale, now, initTier = null, initScore = null, onCancel, onSave }: { t: ReturnType<typeof merged>; seasons: number[] | null; eps: SeasonEps[]; scale: 5 | 10; now?: boolean; initTier?: string | null; initScore?: number | null; onCancel: () => void; onSave: (at: string, tier: string | null, score: number | null) => void }) {
  const list = seasons ?? seasonsOf(t).map((x) => x.n);
  const lastSeason = list[list.length - 1];
  // Default: the day the last chosen season finished airing. If its episodes aren't loaded yet, use the season's premiere,
  // then the show's first air date — never "today" unless we know nothing at all.
  const finale = (eps.find((e) => e.season === lastSeason)?.episodes ?? []).map((e) => e.air_date).filter((d): d is string => !!d && d <= todayIso()).sort().pop();
  const fallback = finale ?? seasonsOf(t).find((x) => x.n === lastSeason)?.air_date ?? t.release_date ?? null;
  const [day, setDay] = useState<string>(now ? todayIso() : fallback ?? todayIso());
  const touched = useRef(false);
  useEffect(() => { if (!now && !touched.current && fallback) setDay(fallback); }, [fallback, now]);
  const [tier, setTier] = useState<string | null>(initTier);
  const [score, setScore] = useState<number | null>(initScore);
  return (
    <div className="sheet-wrap">
      <button className="sheet-scrim" aria-label="Close" onClick={onCancel} />
      <div className="sheet" role="dialog" aria-label="Past viewing">
        <div className="stack-sm"><strong className="sheet-title">{scopeLabel(seasons, t).split(' · ')[0]}</strong><span className="muted small">{t.title} · watched before you started tracking</span></div>
        <div className="score-row"><label htmlFor="past-day" className="strong">Finished on</label><DateField id="past-day" label="Finished on" value={day} onChange={(d) => { touched.current = true; setDay(d); }} /></div>
        <span className="muted small">Don’t remember? Keep the date the season finished airing — it sorts the entry into the right place in Watched.</span>
        <span className="muted small">Your rating of the show as a whole — you’ll rate the seasons next.</span>
        <RatingTiles value={tier} onPick={setTier} />
        <ScoreStepper size="sm" label="Score" value={score} scale={scale} onChange={setScore} />
        <div className="row nowrap"><button className="btn grow" onClick={onCancel}>Cancel</button><button className="btn primary grow" onClick={() => onSave(new Date(day + 'T20:00:00').toISOString(), tier, score)}>Add to Watched</button></div>
      </div>
    </div>
  );
}
