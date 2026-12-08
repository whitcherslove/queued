import { useEffect, useMemo, useRef, useState } from 'react';
import type { LibItem, LogRow } from '../lib/types';
import type { Profile } from '../lib/profile';
import { loadEverything, loadMarksDetail, recapAi, type MarkDetail } from '../lib/remote';
import { merged } from '../lib/logic';
import { loadMySteam, steamConnected, useSteamAll } from '../lib/steam';
import { TIERS } from '../lib/scores';
import { computeRecap, funUnits, type Kind, type Pick, type Recap as R } from '../lib/recap';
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
  const [ai, setAi] = useState<{ forecast?: string; roast?: string; busy?: string }>({});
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

  const r = useMemo(() => (items ? computeRecap(year, items, logs, marks, steam) : null), [items, logs, marks, steam, year]);
  const slides = useMemo(() => (r ? buildSlides(r) : []), [r, guess, ai, scale]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (d: number) => setI((x) => Math.max(0, Math.min(slides.length - 1, x + d)));
  const tap = (e: React.MouseEvent) => {
    const hit = (e.target as HTMLElement).closest('button, a, input') as HTMLButtonElement | null;
    if (hit && !hit.disabled) return;   // a used-up button (the answered guess) lets the tap through
    const w = (e.currentTarget as HTMLElement).clientWidth;
    if (e.clientX < w * 0.3) go(-1); else go(1);
  };

  const facts = () => r && ({
    year: r.year, finished: r.byKind, hours: r.totalHours, episodes: r.episodes, pages: r.pages,
    tens: r.tens.slice(0, 8).map((p) => p.label), best: Object.fromEntries(KINDS.filter((k) => r.best[k]).map((k) => [k, r.best[k]!.winner.label])),
    dropped: r.dropped.slice(0, 5).map((p) => p.label), soBadItsGood: r.soBad?.label, binge: r.binge ? r.binge.count + ' episodes of ' + r.binge.item.title.title + ' in one day' : null,
    nightOwlEpisodes: r.nightOwl, streakDays: r.streak, backlog: r.backlogNow, critic: r.critic, persona: r.persona.name,
    lovedDespiteCritics: r.lovedVsCritics?.pick.label, criticsLovedYouDidnt: r.criticsVsYou?.pick.label, steamTop: r.steamTop?.item.title.title
  });
  const askAi = async (kind: 'forecast' | 'roast') => {
    setAi((a) => ({ ...a, busy: kind }));
    try { const text = await recapAi(kind, facts(), 'en'); setAi((a) => ({ ...a, [kind]: text, busy: undefined })); }
    catch (e) { setAi((a) => ({ ...a, busy: undefined })); notify((e as Error).message || 'The AI didn’t answer — try again.'); }
  };

  function poster(p: { item: LibItem } | null, w = 120) {
    if (!p) return null;
    const t = p.item.title;
    return <div className="rc-poster" style={{ width: w, height: Math.round(w * 1.5) }}>{t.poster_url ? <img src={t.poster_url} alt="" /> : <span>{t.title}</span>}</div>;
  }
  function rating(p: Pick) {
    const t = tier(p.tier);
    return <span className="rc-rate">{t && <span className="tier-under" style={{ background: t.color }}>{t.label}</span>}{p.score != null && <ScoreRing value={p.score} scale={scale} size={34} fontSize={12} />}</span>;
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
    KINDS.forEach((k) => {
      const b = r.best[k]; if (!b) return;
      s.push({ id: 'best-' + k, bg: `linear-gradient(160deg,${KIND[k].color}55,#121214 72%)`, body: <>
        <div className="rc-kicker">{KIND[k].best} of {r.year}</div>
        <div className="rc-hero">{poster(b.winner, 150)}{(b.winner.item.platinum || b.winner.item.steam_complete) && <span className="rc-trophy">🏆</span>}</div>
        <div className="rc-big">{b.winner.label}</div>
        {rating(b.winner)}
        {b.runner && <p className="rc-small">Runner-up: {b.runner.label}</p>}
        <p className="rc-small">Out of {plural(b.count, 'new ' + KIND[k].one)} from {r.year} you rated</p>
      </> });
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
      <div className="rc-ai">
        {ai.forecast ? <div className="rc-aitext"><div className="rc-cap">🔮 {r.year + 1} forecast</div>{ai.forecast}</div>
          : <button className="rc-btn" disabled={!!ai.busy} onClick={() => askAi('forecast')}>{ai.busy === 'forecast' ? 'Looking into the future…' : '🔮 Forecast for ' + (r.year + 1)}</button>}
        {ai.roast ? <div className="rc-aitext"><div className="rc-cap">🔥 Roast</div>{ai.roast}</div>
          : <button className="rc-btn" disabled={!!ai.busy} onClick={() => askAi('roast')}>{ai.busy === 'roast' ? 'Sharpening jokes…' : '🔥 Roast my year'}</button>}
      </div>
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

const loadImg = (src: string | null) => new Promise<HTMLImageElement | null>((ok) => {
  if (!src) return ok(null);
  const im = new Image(); im.crossOrigin = 'anonymous';
  im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src;
  setTimeout(() => ok(null), 6000);
});

async function drawCard(r: R, profile: Profile, shape: 'story' | 'square'): Promise<Blob> {
  const W = 1080, H = shape === 'story' ? 1920 : 1080;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  try { await document.fonts.ready; } catch { /* ignore */ }
  const grad = g.createLinearGradient(0, 0, W * 0.4, H);
  grad.addColorStop(0, '#2B1D5C'); grad.addColorStop(0.55, '#5A2A6B'); grad.addColorStop(1, '#121214');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const pad = 80; let y = shape === 'story' ? 150 : 90;
  const text = (t: string, size: number, color = '#F2EFE8', font = 'Onest', weight = 600, x = pad) => { g.font = `${weight} ${size}px '${font}', sans-serif`; g.fillStyle = color; g.fillText(t, x, y); };
  // who
  const av = await loadImg(profile.avatar_url);
  if (av) { g.save(); g.beginPath(); g.arc(pad + 36, y - 22, 36, 0, Math.PI * 2); g.clip(); g.drawImage(av, pad, y - 58, 72, 72); g.restore(); }
  text((profile.display_name || profile.handle || 'My') + ' · ' + r.year, 40, '#F2EFE8', 'Onest', 600, av ? pad + 92 : pad);
  y += shape === 'story' ? 140 : 100;
  let big = shape === 'story' ? 150 : 110;
  g.font = `700 ${big}px 'Oswald', sans-serif`;
  while (big > 60 && g.measureText(r.year + ' WRAPPED').width > W - pad * 2) { big -= 6; g.font = `700 ${big}px 'Oswald', sans-serif`; }
  g.fillStyle = '#F2EFE8'; g.fillText(r.year + ' WRAPPED', pad, y);
  y += shape === 'story' ? 110 : 80;
  text(r.persona.emoji + ' ' + r.persona.name, shape === 'story' ? 58 : 46, '#FFD98A', 'Onest', 700);
  // numbers
  y += shape === 'story' ? 110 : 80;
  const stats: [string, string][] = [[n(r.total), 'finished'], [n(r.totalHours), 'hours'], ...KINDS.filter((k) => r.byKind[k]).map((k) => [String(r.byKind[k]), KIND[k].many] as [string, string])].slice(0, 5) as [string, string][];
  const perRow = shape === 'story' ? 3 : 4;
  if (shape === 'square') stats.splice(4);
  const colW = (W - pad * 2) / Math.min(perRow, stats.length);
  stats.forEach(([v, l], k) => {
    const row = Math.floor(k / perRow), col = k % perRow, x = pad + col * colW, yy = y + row * (shape === 'story' ? 170 : 130);
    g.font = `700 ${shape === 'story' ? 92 : 70}px 'Oswald', sans-serif`; g.fillStyle = '#F2EFE8'; g.fillText(v, x, yy);
    g.font = `500 34px 'Onest', sans-serif`; g.fillStyle = '#C9C2D8'; g.fillText(l, x, yy + 46);
  });
  y += Math.ceil(stats.length / perRow) * (shape === 'story' ? 170 : 130) + 30;
  // best of the year / top
  const picks: Pick[] = KINDS.map((k) => r.best[k]?.winner).filter((x): x is Pick => !!x);
  const list = (picks.length ? picks : r.tens).slice(0, shape === 'story' ? 4 : 3);
  if (list.length) {
    text(picks.length ? 'Best of ' + r.year : '10 out of 10', 38, '#C9C2D8', 'Onest', 600);
    y += 40;
    const pw = shape === 'story' ? 215 : 140, ph = pw * 1.5, gap = shape === 'story' ? (W - pad * 2 - pw * 4) / 3 : 30;
    const imgs = await Promise.all(list.map((p) => loadImg(p.item.title.poster_url)));
    list.forEach((p, k) => {
      const x = pad + k * (pw + gap);
      g.fillStyle = '#2A2A30'; g.fillRect(x, y, pw, ph);
      const im = imgs[k]; if (im) g.drawImage(im, x, y, pw, ph);
      g.font = `600 26px 'Onest', sans-serif`; g.fillStyle = '#F2EFE8';
      let name = p.item.title.title; while (name.length > 3 && g.measureText(name).width > pw) name = name.slice(0, -2).trimEnd() + '…';
      g.fillText(name, x, y + ph + 40);
    });
    y += ph + 80;
  }
  g.font = `700 40px 'Oswald', sans-serif`; g.fillStyle = '#F2EFE8'; g.fillText('QUEUED', pad, H - 70);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/png'));
}
