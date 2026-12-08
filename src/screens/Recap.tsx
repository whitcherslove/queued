import { useEffect, useMemo, useRef, useState } from 'react';
import type { LibItem, LogRow } from '../lib/types';
import type { Profile } from '../lib/profile';
import { imageBlob, loadEverything, loadMarksDetail, recapAi, type MarkDetail, type RecapAi } from '../lib/remote';
import { merged } from '../lib/logic';
import { loadMySteam, steamConnected, useSteamAll } from '../lib/steam';
import { TIERS } from '../lib/scores';
import { computeRecap, funUnits, type Kind, type Pick, type Recap as R, type Tie, type TieChoices } from '../lib/recap';
import { useBackLayer } from '../lib/back';
import { notify } from '../lib/dialog';
import ScoreRing from '../components/ScoreRing';
import Avatar from '../components/Avatar';

/** Year recap: full-screen stories, tap right/left to move, ends with a card to share. */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KIND: Record<Kind, { one: string; many: string; emoji: string; color: string; best: string }> = {
  movies: { one: 'movie', many: 'movies', emoji: '🎬', color: '#FFAC96', best: 'Movie' },
  tv: { one: 'show', many: 'shows', emoji: '📺', color: '#B3A3FF', best: 'Show' },
  games: { one: 'game', many: 'games', emoji: '🎮', color: '#5CDED2', best: 'Game' },
  books: { one: 'book', many: 'books', emoji: '📚', color: '#F4A7C3', best: 'Book' }
};
const KINDS: Kind[] = ['movies', 'tv', 'games', 'books'];
const tier = (id: string | null) => TIERS.find((t) => t.id === id);
const n = (x: number) => Math.round(x).toLocaleString('en-GB');
const plural = (c: number, one: string, many = one + 's') => n(c) + ' ' + (c === 1 ? one : many);
const dayName = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

interface Slide { id: string; bg: string; body: JSX.Element }

export default function Recap({ year, profile, onClose }: { year: number; profile: Profile; onClose: () => void }) {
  const [items, setItems] = useState<LibItem[] | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [marks, setMarks] = useState<MarkDetail[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [i, setI] = useState(0);
  const [guess, setGuess] = useState<Kind | null>(null);
  const [ai, setAi] = useState<{ res?: RecapAi; busy?: boolean }>(() => {
    try { const v = localStorage.getItem('queued.recapAi.' + year); return v ? { res: JSON.parse(v) as RecapAi } : {}; } catch { return {}; }
  });
  const steam = useSteamAll();
  const scale = profile.settings.scale ?? 5;
  useBackLayer(true, onClose);

  useEffect(() => {
    (async () => {
      try {
        const all = await loadEverything();
        setItems(all.items.map((x) => ({ ...x, title: merged(x.title, x.overrides) })));
        setLogs(all.logs.map((l) => ({ ...l, library: { ...l.library, title: merged(l.library.title, l.library.overrides) } })));
        try { setMarks(await loadMarksDetail(year + '-01-01T00:00:00', (year + 1) + '-01-01T00:00:00')); } catch { setMarks([]); }
        if (steamConnected()) loadMySteam().catch(() => undefined);
      } catch { setFailed(true); }
    })();
  }, [year]);

  // ties you broke in a duel; kept on this device
  const tiesKey = 'queued.recapTies.' + year;
  const [ties, setTies] = useState<TieChoices>(() => { try { return JSON.parse(localStorage.getItem('queued.recapTies.' + year) ?? '{}') as TieChoices; } catch { return {}; } });
  const [duelOn, setDuelOn] = useState<string | null>(null);
  const pickTie = (key: string, winner: string) => setTies((t) => {
    const next = { ...t, [key]: [...(t[key] ?? []).filter((x) => x !== winner), winner] };
    try { localStorage.setItem(tiesKey, JSON.stringify(next)); } catch { /* fine */ }
    return next;
  });
  const r = useMemo(() => (items ? computeRecap(year, items, logs, marks, steam, new Date(), ties) : null), [items, logs, marks, steam, year, ties]);
  const slides = useMemo(() => (r ? buildSlides(r) : []), [r, guess, ai, scale, duelOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (d: number) => setI((x) => Math.max(0, Math.min(slides.length - 1, x + d)));
  const tap = (e: React.MouseEvent) => {
    const hit = (e.target as HTMLElement).closest('button, a, input') as HTMLButtonElement | null;
    if (hit && !hit.disabled) return;   // a used-up button (the answered guess) lets the tap through
    const w = (e.currentTarget as HTMLElement).clientWidth;
    if (e.clientX < w * 0.3) go(-1); else go(1);
  };

  // what the AI gets: every title tagged with its kind and release year, so a movie is never mistaken for a book
  const facts = () => {
    if (!r) return null;
    const kindOf = (p: Pick) => KIND[p.item.section === 'movies' ? 'movies' : p.item.section === 'tv' ? 'tv' : p.item.section === 'books' ? 'books' : 'games'].one;
    const yr = (p: Pick) => p.item.title.year ?? (p.item.title.release_date ? Number(p.item.title.release_date.slice(0, 4)) : null);
    const tag = (p: Pick | null | undefined) => (p ? { title: p.label, kind: kindOf(p), released: yr(p), rating: tier(p.tier)?.label ?? null } : null);
    return {
      year: r.year, finished: r.byKind, hoursTotal: r.totalHours, hoursByKind: Object.fromEntries(KINDS.map((k) => [k, Math.round(r.hours[k])])),
      episodes: r.episodes, booksPages: r.pages, activeDays: r.activeDays, longestStreakDays: r.streak, episodesAfterMidnight: r.nightOwl,
      busiestMonth: MONTHS[r.busiest], quietestMonth: MONTHS[r.quietest],
      bestOfTheYear: Object.fromEntries(KINDS.filter((k) => r.best[k]).map((k) => [k, r.best[k]!.top.slice(0, 3).map(tag)])),
      topAnyYear: Object.fromEntries(KINDS.filter((k) => r.bestAll[k]).map((k) => [k, r.bestAll[k]!.top.slice(0, 5).map(tag)])),
      perfectTens: r.tens.slice(0, 12).map(tag), soBadItsGood: tag(r.soBad), dropped: r.dropped.slice(0, 6).map(tag),
      oldestFinished: tag(r.oldest), dayOneWatches: r.dayOne.slice(0, 5).map(tag),
      biggestBinge: r.binge ? { show: r.binge.item.title.title, episodes: r.binge.count, day: r.binge.day } : null,
      lovedDespiteCritics: r.lovedVsCritics ? { ...tag(r.lovedVsCritics.pick), metascore: r.lovedVsCritics.meta } : null,
      criticsLovedYouDidnt: r.criticsVsYou ? { ...tag(r.criticsVsYou.pick), metascore: r.criticsVsYou.meta } : null,
      asACritic: r.critic, tierCounts: r.tierCounts,
      backlog: { addedThisYear: r.added, finishedThisYear: r.finishedAll, waitingNow: r.backlogNow, clearsBy: r.clearYear, waitingLongest: r.oldestBacklog?.item.title.title ?? null },
      steam: r.steamTop ? { mostPlayed: r.steamTop.item.title.title, hours: Math.round(r.steamTop.hours), deckGames: r.deckGames, pcGames: r.pcGames } : null,
      trophies: { platinums: r.platinums, perfectSteam: r.perfects, rarest: r.rarest ? r.rarest.name + ' in ' + r.rarest.item.title.title + ' (' + r.rarest.pct.toFixed(1) + '%)' : null },
      persona: r.persona.name
    };
  };
  const askAi = async () => {
    setAi((a) => ({ ...a, busy: true }));
    try {
      const res = await recapAi(year, facts());
      setAi({ res, busy: false });
      try { localStorage.setItem('queued.recapAi.' + year, JSON.stringify(res)); } catch { /* fine */ }
    } catch (e) { setAi((a) => ({ ...a, busy: false })); notify((e as Error).message || 'The AI didn’t answer — try again.'); }
  };

  function poster(p: { item: LibItem } | null, w = 120) {
    if (!p) return null;
    const t = p.item.title;
    return <div className="rc-poster" style={{ width: w, height: Math.round(w * 1.5) }}>{t.poster_url ? <img src={t.poster_url} alt="" /> : <span>{t.title}</span>}</div>;
  }
  function rating(p: Pick, small = false) {
    const t = tier(p.tier);
    return <span className={'rc-rate' + (small ? ' sm' : '')}>{t && !small && <span className="tier-under" style={{ background: t.color }}>{t.label}</span>}{t && small && <i className="rc-dot" style={{ background: t.color }} title={t.label} />}{p.score != null && <ScoreRing value={p.score} scale={scale} size={small ? 28 : 34} fontSize={small ? 10 : 12} />}</span>;
  }

  function buildSlides(r: R): Slide[] {
    const s: Slide[] = [];
    const top = KINDS.slice().sort((a, b) => r.byKind[b] - r.byKind[a])[0];
    s.push({ id: 'intro', bg: 'linear-gradient(160deg,#2B1D5C,#121214 70%)', body: <>
      <div className="rc-kicker">Queued · {r.year}</div>
      <div className="rc-huge">{r.year}<br />wrapped</div>
      <p className="rc-lead">{r.total ? <>You finished <b>{plural(r.total, 'thing')}</b> this year. Let’s look back.</> : 'Nothing finished this year yet — but let’s see what we’ve got.'}</p>
      <div className="rc-hint">Tap to continue →</div>
    </> });
    if (r.total) s.push({ id: 'guess', bg: 'linear-gradient(160deg,#173E3A,#121214 70%)', body: <>
      <div className="rc-kicker">Quick guess</div>
      <div className="rc-big">What did you finish most of?</div>
      <div className="rc-guess">{KINDS.map((k) => (
        <button key={k} className={'rc-gbtn' + (guess ? (k === top ? ' right' : k === guess ? ' wrong' : ' dim') : '')} onClick={() => setGuess(k)} disabled={!!guess}>
          <span>{KIND[k].emoji} {KIND[k].many[0].toUpperCase() + KIND[k].many.slice(1)}</span>{guess && <b>{r.byKind[k]}</b>}
        </button>))}</div>
      {guess && <p className="rc-lead">{guess === top ? 'Spot on. You know yourself.' : 'Nope — it was ' + KIND[top].many + '.'}</p>}
    </> });
    // time
    const maxH = Math.max(1, ...KINDS.map((k) => r.hours[k]));
    const units = funUnits(r);
    s.push({ id: 'time', bg: 'linear-gradient(160deg,#3A2A12,#121214 70%)', body: <>
      <div className="rc-kicker">Time well spent</div>
      <div className="rc-huge">{n(r.totalHours)}<small> hours</small></div>
      <div className="rc-bars">{KINDS.filter((k) => r.hours[k] >= 0.5).map((k) => (
        <div key={k} className="rc-bar"><span>{KIND[k].emoji}</span><i style={{ width: Math.max(4, (r.hours[k] / maxH) * 100) + '%', background: KIND[k].color }} /><b>{n(r.hours[k])} h</b></div>))}</div>
      {r.episodes > 0 && <p className="rc-small">{plural(r.episodes, 'episode')}{r.pages ? ' · ' + n(r.pages) + ' pages' : ''}</p>}
      {units.length > 0 && <p className="rc-lead">That’s about {units.slice(0, 2).join(', or ')}.</p>}
    </> });
    if (r.first && r.last && r.total > 1) s.push({ id: 'firstlast', bg: 'linear-gradient(160deg,#16314F,#121214 70%)', body: <>
      <div className="rc-kicker">Bookends</div>
      <div className="rc-pair">
        <div>{poster(r.first, 110)}<div className="rc-cap">First of the year</div><div className="rc-name">{r.first.label}</div><div className="rc-small">{dayName(r.first.at.slice(0, 10))}</div></div>
        <div>{poster(r.last, 110)}<div className="rc-cap">Latest</div><div className="rc-name">{r.last.label}</div><div className="rc-small">{dayName(r.last.at.slice(0, 10))}</div></div>
      </div>
    </> });
    if (r.total > 2) {
      const mx = Math.max(1, ...r.months);
      s.push({ id: 'months', bg: 'linear-gradient(160deg,#1F3A1A,#121214 70%)', body: <>
        <div className="rc-kicker">Month by month</div>
        <div className="rc-big">{MONTHS[r.busiest]} was your month</div>
        <div className="rc-cols">{r.months.map((v, m) => <div key={m} className={'rc-col' + (m === r.busiest ? ' hot' : '')}><i style={{ height: Math.max(3, (v / mx) * 100) + '%' }} /><span>{MONTHS[m][0]}</span></div>)}</div>
        <p className="rc-lead"><b>{plural(r.months[r.busiest], 'thing')}</b> finished in {MONTHS[r.busiest]}. The quietest: {MONTHS[r.quietest]}{r.months[r.quietest] ? ' (' + r.months[r.quietest] + ')' : ' — nothing at all'}.</p>
      </> });
    }
    if (r.tens.length) s.push({ id: 'tens', bg: 'linear-gradient(160deg,#0F3B2E,#121214 70%)', body: <>
      <div className="rc-kicker">Your 10 out of 10s</div>
      <div className="rc-big">{r.tens.length === 1 ? 'Just one perfect thing' : plural(r.tens.length, 'perfect thing')}</div>
      <div className="rc-grid">{r.tens.slice(0, 12).map((p) => <div key={p.item.id + p.at}>{poster(p, 76)}<div className="rc-tiny">{p.label}</div></div>)}</div>
      {r.tens.length > 12 && <p className="rc-small">…and {r.tens.length - 12} more</p>}
    </> });
    const relYear = (p: Pick) => p.item.title.year ?? (p.item.title.release_date ? Number(p.item.title.release_date.slice(0, 4)) : null);
    const place = (p: Pick) => (p.rank ?? 0) + (p.tied ? '=' : '');
    const topSlide = (id: string, k: Kind, kicker: string, top: Pick[], tie: Tie | null, foot: string, showYear: boolean): Slide => {
      const w = top[0], trophy = (w.item.platinum || w.item.steam_complete) && <span className="rc-trophy">🏆</span>;
      const yr = (p: Pick) => (showYear && relYear(p) ? <span className="rc-yr"> · {relYear(p)}</span> : null);
      const firstTie = !!tie && tie.rank === 1;
      const duel = tie && (firstTie || duelOn === id) ? <Duel key={tie.key + tie.picks.length} tie={tie} first={firstTie} poster={poster} onPick={(winner) => { pickTie(tie.key, winner); setDuelOn(null); }} /> : null;
      const row = (p: Pick) => <li key={p.item.id + p.at}><span className={'rc-rank' + (p.tied ? ' tied' : '')}>{place(p)}</span>{poster(p, 26)}<span className="rc-tname">{p.label}{yr(p)}</span>{rating(p, true)}</li>;
      return { id, bg: `linear-gradient(160deg,${KIND[k].color}55,#121214 72%)`, body: <>
        <div className="rc-kicker">{kicker}</div>
        {firstTie ? duel
          : top.length > 3
            ? <div className="rc-vs"><div className="rc-hero">{poster(w, 96)}{trophy}</div>
                <div><div className="rc-big sm">{w.label}{yr(w)}</div>{rating(w)}</div></div>
            : <><div className="rc-hero">{poster(w, 150)}{trophy}</div>
                <div className="rc-big">{w.label}{yr(w)}</div>
                {rating(w)}</>}
        {!firstTie && duel}
        {(firstTie ? top.length > 0 : top.length > 1) && <ol className="rc-top">{(firstTie ? top : top.slice(1)).map(row)}</ol>}
        {tie && !firstTie && duelOn !== id && <button className="rc-btn ghost sm" onClick={() => setDuelOn(id)}>Break the tie for #{tie.rank}</button>}
        <p className="rc-small">{foot}</p>
      </> };
    };
    KINDS.forEach((k) => {
      const b = r.best[k], all = r.bestAll[k];
      if (b) s.push(topSlide('best-' + k, k, KIND[k].best + ' of ' + r.year, b.top, b.tie,
        (b.count > b.top.length ? `Top ${b.top.length} of ` : 'Out of ') + plural(b.count, 'new ' + KIND[k].one) + ' from ' + r.year + ' you rated', false));
      // then: everything you finished this year, whatever year it came out — only if that's a different list
      const same = !!b && !!all && all.count === b.count;
      if (all && !same) s.push(topSlide('all-' + k, k, 'Your top ' + KIND[k].many + ' of ' + r.year, all.top, all.tie,
        'Any year · finished in ' + r.year + ' · ' + (all.count > all.top.length ? `top ${all.top.length} of ${n(all.count)}` : plural(all.count, KIND[k].one)), true));
    });
    if (r.lovedVsCritics || r.criticsVsYou) s.push({ id: 'critics', bg: 'linear-gradient(160deg,#4A1C2C,#121214 70%)', body: <>
      <div className="rc-kicker">You vs the critics</div>
      {r.lovedVsCritics && <div className="rc-vs">{poster(r.lovedVsCritics.pick, 80)}<div><div className="rc-cap">You loved it, critics didn’t</div><div className="rc-name">{r.lovedVsCritics.pick.label}</div><div className="rc-small">Metascore {r.lovedVsCritics.meta}</div>{rating(r.lovedVsCritics.pick)}</div></div>}
      {r.criticsVsYou && <div className="rc-vs">{poster(r.criticsVsYou.pick, 80)}<div><div className="rc-cap">Critics loved it, you didn’t</div><div className="rc-name">{r.criticsVsYou.pick.label}</div><div className="rc-small">Metascore {r.criticsVsYou.meta}</div>{rating(r.criticsVsYou.pick)}</div></div>}
    </> });
    if (r.rated >= 3) {
      const word = r.critic === 'generous' ? 'The generous one' : r.critic === 'strict' ? 'The tough critic' : 'The fair judge';
      s.push({ id: 'critic', bg: 'linear-gradient(160deg,#3B2F0E,#121214 70%)', body: <>
        <div className="rc-kicker">You as a critic</div>
        <div className="rc-big">{word}</div>
        <p className="rc-lead">{Math.round(r.generousShare * 100)}% of what you rated got Awesome or better.</p>
        <div className="rc-tiers">{TIERS.filter((t) => t.id !== 'dropped').map((t) => (
          <div key={t.id} className="rc-tier"><span className="tier-under" style={{ background: t.color }}>{t.label}</span><b>{r.tierCounts[t.id] ?? 0}</b></div>))}</div>
        {r.soBad && <p className="rc-small">So bad it’s good of the year: <b>{r.soBad.label}</b></p>}
      </> });
    }
    const recs: [string, string, string][] = [];
    if (r.binge) recs.push(['🍿', 'Longest binge', `${r.binge.count} episodes of ${r.binge.item.title.title} on ${dayName(r.binge.day)}`]);
    if (r.streak > 1) recs.push(['🔥', 'Longest streak', `${r.streak} days in a row`]);
    if (r.nightOwl > 0) recs.push(['🦉', 'Night owl', `${plural(r.nightOwl, 'episode')} after midnight`]);
    if (r.dayOne.length) recs.push(['⚡', 'Day one', `${plural(r.dayOne.length, 'thing')} right after release — like ${r.dayOne[r.dayOne.length - 1].label}`]);
    if (r.activeDays) recs.push(['📅', 'Active days', `${r.activeDays} days with something watched, played or read`]);
    if (recs.length) s.push({ id: 'records', bg: 'linear-gradient(160deg,#3D1F0C,#121214 70%)', body: <>
      <div className="rc-kicker">Records</div>
      <div className="rc-recs">{recs.map(([e, a, b]) => <div key={a} className="rc-rec"><span className="rc-emoji">{e}</span><div><div className="rc-cap">{a}</div><div className="rc-name">{b}</div></div></div>)}</div>
    </> });
    s.push({ id: 'backlog', bg: 'linear-gradient(160deg,#20263F,#121214 70%)', body: <>
      <div className="rc-kicker">The backlog</div>
      <div className="rc-pair num">
        <div><div className="rc-huge">{r.added}</div><div className="rc-cap">added</div></div>
        <div><div className="rc-huge">{r.finishedAll}</div><div className="rc-cap">finished</div></div>
      </div>
      <p className="rc-lead">{r.added > r.finishedAll ? `It grew by ${r.added - r.finishedAll}. Classic.` : r.added < r.finishedAll ? `You actually shrank it by ${r.finishedAll - r.added}. Respect.` : 'Perfectly balanced.'}</p>
      {r.clearYear && r.backlogNow > 0 && <p className="rc-small">{r.backlogNow} still waiting. At this pace you’ll clear it in <b>{r.clearYear}</b>.</p>}
      {r.oldestBacklog && <p className="rc-small">Waiting the longest: <b>{r.oldestBacklog.item.title.title}</b>, since {new Date(r.oldestBacklog.since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</p>}
    </> });
    if (r.dropped.length || r.oldest) s.push({ id: 'odd', bg: 'linear-gradient(160deg,#2E1A3F,#121214 70%)', body: <>
      {r.oldest && <><div className="rc-kicker">Time machine</div>
        <div className="rc-vs">{poster(r.oldest, 80)}<div><div className="rc-cap">The oldest thing you finished</div><div className="rc-name">{r.oldest.label}</div><div className="rc-small">from {r.oldest.item.title.year ?? r.oldest.item.title.release_date?.slice(0, 4)}</div></div></div></>}
      {r.dropped.length > 0 && <><div className="rc-kicker" style={{ marginTop: 26 }}>Dropped</div>
        <div className="rc-vs">{poster(r.dropped[r.dropped.length - 1], 80)}<div><div className="rc-cap">{plural(r.dropped.length, 'thing')} didn’t make it</div><div className="rc-name">{r.dropped.slice(-3).map((p) => p.label).join(', ')}</div></div></div></>}
    </> });
    if (r.steamTop || r.platinums || r.perfects || r.rarest) s.push({ id: 'games', bg: 'linear-gradient(160deg,#0E2F45,#121214 70%)', body: <>
      <div className="rc-kicker">Games</div>
      {r.steamTop && <div className="rc-vs">{poster(r.steamTop, 80)}<div><div className="rc-cap">Couldn’t put it down</div><div className="rc-name">{r.steamTop.item.title.title}</div><div className="rc-small">{n(r.steamTop.hours)} hours on Steam</div></div></div>}
      {(r.deckGames + r.pcGames) > 0 && <p className="rc-small">Steam Deck {r.deckGames} · PC {r.pcGames}</p>}
      {(r.platinums + r.perfects) > 0 && <div className="rc-big">🏆 {r.platinums ? plural(r.platinums, 'platinum') : ''}{r.platinums && r.perfects ? ' · ' : ''}{r.perfects ? r.perfects + ' at 100%' : ''}</div>}
      {r.rarest && <p className="rc-small">Rarest achievement: <b>{r.rarest.name}</b> in {r.rarest.item.title.title} — only {r.rarest.pct.toFixed(1)}% of players</p>}
    </> });
    if (r.total) s.push({ id: 'ai', bg: 'linear-gradient(160deg,#36204A,#121214 70%)', body: <>
      <div className="rc-kicker">The AI has thoughts</div>
      {!ai.res ? <>
        <div className="rc-big">Let the AI judge your {r.year}</div>
        <p className="rc-lead">A verdict, a little roast and three predictions for {r.year + 1}.</p>
        <button className="rc-btn" disabled={!!ai.busy} onClick={() => askAi()}>{ai.busy ? 'Thinking about your year…' : '🔮 Judge my year'}</button>
      </> : <div className="rc-ai" key={ai.res.verdict + ai.res.roast.join('')}>
        {ai.res.verdict && <div className="rc-verdict">“{ai.res.verdict}”</div>}
        {ai.res.roast.length > 0 && <><div className="rc-cap">🔥 Roast</div>{ai.res.roast.map((t, k) => <div key={'r' + k} className="rc-line" style={{ animationDelay: (0.3 + k * 0.35) + 's' }}>{t}</div>)}</>}
        {ai.res.forecast.length > 0 && <><div className="rc-cap">🔮 {r.year + 1}</div>{ai.res.forecast.map((t, k) => <div key={'f' + k} className="rc-line fc" style={{ animationDelay: (1.4 + k * 0.35) + 's' }}>{t}</div>)}</>}
        <button className="rc-btn ghost sm" disabled={!!ai.busy} onClick={() => askAi()}>{ai.busy ? 'Thinking…' : 'Another take'}</button>
      </div>}
    </> });
    s.push({ id: 'persona', bg: 'linear-gradient(160deg,#1C2F5E,#5A2A6B 55%,#121214)', body: <>
      <div className="rc-kicker">Your {r.year}, in one word</div>
      <div className="rc-emoji big">{r.persona.emoji}</div>
      <div className="rc-huge sm">{r.persona.name}</div>
      <p className="rc-lead">{r.persona.why}</p>
      <ShareBlock r={r} profile={profile} />
    </> });
    return s;
  }

  const slide = slides[Math.min(i, slides.length - 1)];
  return (
    <div className="recap" role="dialog" aria-label={'Your ' + year}>
      {!r ? <div className="rc-slide" style={{ background: '#121214' }}><div className="rc-body center">{failed ? <><p className="rc-lead">Couldn’t load your year. Check the connection and try again.</p><button className="rc-btn" onClick={onClose}>Close</button></> : <p className="rc-lead">Counting your year…</p>}</div></div>
        : <div className="rc-slide" style={{ background: slide.bg }} onClick={tap}>
          <div className="rc-progress">{slides.map((x, k) => <i key={x.id} className={k < i ? 'done' : k === i ? 'now' : ''} />)}</div>
          <button className="rc-close" aria-label="Close" onClick={onClose}>✕</button>
          <div className="rc-body" key={slide.id}>{slide.body}</div>
        </div>}
    </div>
  );
}

/* ---------------- tie duel ---------------- */

/** Head to head: the current favourite against the next one, until one is left. */
function Duel({ tie, first, poster, onPick }: { tie: Tie; first: boolean; poster: (p: Pick, w?: number) => JSX.Element | null; onPick: (titleId: string) => void }) {
  const [champ, setChamp] = useState(0);
  const [next, setNext] = useState(1);
  const a = tie.picks[champ], b = tie.picks[next];
  const choose = (which: number) => {
    const c = which;
    if (next + 1 >= tie.picks.length) { onPick(tie.picks[c].item.title_id); return; }
    setChamp(c); setNext(next + 1);
  };
  return (
    <div className="rc-duel">
      <div className="rc-big sm">{first ? 'It’s a tie for first' : 'Tie for #' + tie.rank}</div>
      <p className="rc-small">Same rating — which one wins?{tie.picks.length > 2 ? ` (${next} of ${tie.picks.length - 1})` : ''}</p>
      <div className="rc-duel-row">
        {[champ, next].map((ix, side) => { const p = ix === champ ? a : b; return (
          <button key={p.item.id + side} className="rc-duel-pick" onClick={() => choose(ix)}>{poster(p, 120)}<span>{p.label}</span></button>); })}
      </div>
    </div>
  );
}

/* ---------------- share card ---------------- */

function ShareBlock({ r, profile }: { r: R; profile: Profile }) {
  const [shape, setShape] = useState<'story' | 'square'>('story');
  const [url, setUrl] = useState<string | null>(null);
  const blob = useRef<Blob | null>(null);
  useEffect(() => {
    let off = false;
    drawCard(r, profile, shape).then((b) => { if (off) return; blob.current = b; setUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(b); }); }).catch(() => undefined);
    return () => { off = true; };
  }, [r, profile, shape]);
  const file = () => new File([blob.current!], `queued-${r.year}.png`, { type: 'image/png' });
  const share = async () => {
    if (!blob.current) return;
    try {
      if (navigator.canShare?.({ files: [file()] })) await navigator.share({ files: [file()], text: `My ${r.year} in Queued` });
      else save();
    } catch { /* cancelled */ }
  };
  const save = () => { if (!url) return; const a = document.createElement('a'); a.href = url; a.download = `queued-${r.year}.png`; a.click(); };
  return (
    <div className="rc-share">
      <div className="rc-seg"><button className={shape === 'story' ? 'on' : ''} onClick={() => setShape('story')}>Story</button><button className={shape === 'square' ? 'on' : ''} onClick={() => setShape('square')}>Square</button></div>
      {url ? <img className={'rc-card ' + shape} src={url} alt="Your year card" /> : <div className={'rc-card ' + shape} />}
      <div className="rc-row"><button className="rc-btn" onClick={share}>Share</button><button className="rc-btn ghost" onClick={save}>Save image</button></div>
      <div className="rc-me"><Avatar url={profile.avatar_url} email={profile.handle ?? profile.email} size={22} /><span>{profile.display_name || profile.handle || ''}</span></div>
    </div>
  );
}

/** A picture the canvas may draw: straight from the host if it allows it, otherwise through our server.
 *  (The app's offline cache keeps posters in a form a canvas can't use, so the direct try asks for a fresh copy.) */
const imgFrom = (src: string, cors: boolean) => new Promise<HTMLImageElement | null>((ok) => {
  const im = new Image(); if (cors) im.crossOrigin = 'anonymous';
  const t = window.setTimeout(() => ok(null), 8000);
  im.onload = () => { window.clearTimeout(t); ok(im); }; im.onerror = () => { window.clearTimeout(t); ok(null); }; im.src = src;
});
const usable = (im: HTMLImageElement) => { try { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d')!; g.drawImage(im, 0, 0, 1, 1); g.getImageData(0, 0, 1, 1); return true; } catch { return false; } };
async function loadImg(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return null;
  const direct = await imgFrom(src + (src.includes('?') ? '&' : '?') + 'qcard=1', true);
  if (direct && usable(direct)) return direct;
  try { const b = await imageBlob(src); if (b) { const im = await imgFrom(URL.createObjectURL(b), false); if (im) return im; } } catch { /* no picture */ }
  return null;
}

/** Cover-fit a picture into a box with rounded corners. */
function cover(g: CanvasRenderingContext2D, im: HTMLImageElement | null, x: number, y: number, w: number, h: number, rad = 18) {
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, rad); g.clip();
  g.fillStyle = '#2A2A30'; g.fillRect(x, y, w, h);
  if (im) { const k = Math.max(w / im.width, h / im.height), iw = im.width * k, ih = im.height * k; g.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); }
  g.restore();
}
function fit(g: CanvasRenderingContext2D, t: string, max: number) { let s = t; while (s.length > 3 && g.measureText(s).width > max) s = s.slice(0, -2).trimEnd() + '…'; return s; }

async function drawCard(r: R, profile: Profile, shape: 'story' | 'square'): Promise<Blob> {
  const story = shape === 'story';
  const W = 1080, H = story ? 1920 : 1080, pad = story ? 80 : 64, inner = W - pad * 2;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  try { await document.fonts.ready; } catch { /* ignore */ }
  const grad = g.createLinearGradient(0, 0, W * 0.4, H);
  grad.addColorStop(0, '#2B1D5C'); grad.addColorStop(0.55, '#5A2A6B'); grad.addColorStop(1, '#121214');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const font = (w: number, size: number, fam = 'Onest') => { g.font = `${w} ${size}px '${fam}', sans-serif`; };
  const ink = '#F2EFE8', soft = '#C9C2D8';

  // what goes on it
  const best = KINDS.map((k) => (r.best[k] ? { k, p: r.best[k]!.winner } : null)).filter((x): x is { k: Kind; p: Pick } => !!x);
  // only the "of the year" winners; random 10s don't belong next to them. No winners at all → your 10s instead
  const posters: { cap: string; p: Pick }[] = (best.length ? best.map((b) => ({ cap: KIND[b.k].best + ' of ' + r.year, p: b.p })) : r.tens.map((p) => ({ cap: '10 out of 10', p }))).slice(0, story ? 4 : 3);
  // second row (story only): the best you finished this year from any year — where that's a different title
  const posters2: { cap: string; p: Pick }[] = !story ? [] : KINDS.map((k) => {
    const w = r.bestAll[k]?.top[0];
    if (!w || (r.best[k] && r.best[k]!.winner.item.title_id === w.item.title_id)) return null;
    return { cap: KIND[k].best, p: w };
  }).filter((x): x is { cap: string; p: Pick } => !!x).slice(0, 4);
  const [av, ...imgs] = await Promise.all([loadImg(profile.avatar_url), ...[...posters, ...posters2].map((x) => loadImg(x.p.item.title.poster_url))]);
  const imgs2 = imgs.splice(posters.length);

  let y = story ? 110 : 70;
  // who
  if (av) { g.save(); g.beginPath(); g.arc(pad + 34, y + 34, 34, 0, Math.PI * 2); g.clip(); g.drawImage(av, pad, y, 68, 68); g.restore(); }
  font(600, 36); g.fillStyle = ink; g.textBaseline = 'middle'; g.fillText(profile.display_name || profile.handle || '', av ? pad + 88 : pad, y + 34);
  g.textBaseline = 'alphabetic';
  y += story ? 250 : 175;
  // title
  let big = story ? 160 : 112; font(700, big, 'Oswald');
  while (big > 60 && g.measureText(r.year + ' WRAPPED').width > inner) { big -= 6; font(700, big, 'Oswald'); }
  g.fillStyle = ink; g.fillText(r.year + ' WRAPPED', pad, y);
  y += story ? 80 : 62;
  font(700, story ? 52 : 40); g.fillStyle = '#FFD98A'; g.fillText(fit(g, r.persona.emoji + ' ' + r.persona.name, inner), pad, y);
  if (story) { y += 52; font(500, 32); g.fillStyle = soft; g.fillText(fit(g, r.persona.why, inner), pad, y); }

  // numbers
  y += story ? 150 : 95;
  const stats: [string, string][] = [[n(r.total), 'finished'], [n(r.totalHours), 'hours']];
  KINDS.forEach((k) => { const c = r.byKind[k]; if (c) stats.push([String(c), (c === 1 ? KIND[k].one : KIND[k].many) + (k === 'tv' && r.episodes ? ' · ' + n(r.episodes) + ' ep' : '')]); });
  const cells = stats.slice(0, story ? 6 : 4), per = story ? 3 : 4, colW = inner / per, rowH = story ? 170 : 130;
  cells.forEach(([v, l], k) => {
    const x = pad + (k % per) * colW, yy = y + Math.floor(k / per) * rowH;
    font(700, story ? 88 : 66, 'Oswald'); g.fillStyle = ink; g.fillText(v, x, yy);
    font(500, story ? 30 : 26); g.fillStyle = soft; g.fillText(fit(g, l, colW - 16), x, yy + 44);
  });
  y += Math.ceil(cells.length / per) * rowH + (story ? 30 : 10);

  // posters: one row, or two on a story (new in the year / any year)
  const two = posters2.length > 0;
  const row = (list: { cap: string; p: Pick }[], pics: (HTMLImageElement | null)[], header: string | null) => {
    if (header) { font(700, 24); g.fillStyle = '#FFD98A'; g.fillText(header, pad, y); y += 40; }
    const cols = story ? Math.max(3, list.length) : 3, gap = story ? (cols === 3 ? 34 : 24) : 34;
    const pw = story ? Math.min((inner - gap * (cols - 1)) / cols, two ? 170 : 999) : 200, ph = pw * 1.5;
    list.forEach((x, k) => {
      const px = pad + k * (pw + gap);
      font(600, story ? 21 : 20); g.fillStyle = soft; g.fillText(fit(g, x.cap.toUpperCase(), pw), px, y);
      cover(g, pics[k] ?? null, px, y + 14, pw, ph);
      if (!pics[k]) { font(600, 24); g.fillStyle = ink; g.fillText(fit(g, x.p.item.title.title, pw - 24), px + 12, y + 14 + ph / 2); }
      const t = TIERS.find((tt) => tt.id === x.p.tier);
      if (t) { font(700, 19); const tw = g.measureText(t.label).width + 22; g.fillStyle = t.color; g.beginPath(); g.roundRect(px + 9, y + 14 + ph - 44, tw, 32, 16); g.fill(); g.fillStyle = '#121214'; g.fillText(t.label, px + 20, y + 14 + ph - 21); }
      font(600, story ? 25 : 22); g.fillStyle = ink; g.fillText(fit(g, x.p.item.title.title, pw), px, y + 14 + ph + 34);
    });
    y += 14 + ph + 34;
  };
  if (posters.length) {
    row(posters, imgs, two ? 'NEW IN ' + r.year : null);
    if (two) { y += 56; row(posters2, imgs2, 'ANY YEAR · FINISHED IN ' + r.year); }
    y += story ? (two ? 70 : 80) : 0;
  }

  // records (story only — the square has no room)
  if (story) {
    const recs: string[] = [];
    if (r.tens.length) recs.push('⭐ ' + plural(r.tens.length, 'perfect 10'));
    if (r.binge) recs.push('🍿 ' + r.binge.count + ' episodes in a day');
    if (r.streak > 2) recs.push('🔥 ' + r.streak + ' days in a row');
    if (r.platinums + r.perfects) recs.push('🏆 ' + (r.platinums + r.perfects) + ' completed to 100%');
    if (r.dayOne.length) recs.push('⚡ ' + plural(r.dayOne.length, 'day-one watch', 'day-one watches'));
    if (r.nightOwl) recs.push('🦉 ' + plural(r.nightOwl, 'episode') + ' after midnight');
    font(600, 32); g.fillStyle = ink;
    recs.slice(0, 5).forEach((t, k) => { if (y + k * 58 < H - 150) g.fillText(fit(g, t, inner), pad, y + k * 58); });
  }
  font(700, 40, 'Oswald'); g.fillStyle = ink; g.fillText('QUEUED', pad, H - (story ? 80 : 56));
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/png'));
}
