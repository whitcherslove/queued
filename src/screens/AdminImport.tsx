import { useState } from 'react';
import { adminMyShows, type MsShow } from '../lib/admin';
import { storePending, parseManualId } from '../lib/importer';
import { msCounts, msOpen, msRows, msSourceId, MS_STATUS, type MsChoices } from '../lib/myshows';

/** Admin · Import: a friend's public MyShows profile → matched to TMDB → stored for their email.
 *  The shows come in when the friend opens Queued, quietly (no feed, no Telegram). */
export function ImportTab({ say }: { say: (m: string) => void }) {
  const [login, setLogin] = useState('');
  const [email, setEmail] = useState('');
  const [shows, setShows] = useState<MsShow[] | null>(null);
  const [choices, setChoices] = useState<MsChoices>({});
  const [busy, setBusy] = useState<'' | 'load' | 'send'>('');
  const [showFound, setShowFound] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [err, setErr] = useState('');

  const load = async () => {
    if (!login.trim()) { setErr('Enter the MyShows nickname.'); return; }
    setErr(''); setBusy('load'); setShows(null); setChoices({}); setSent(null);
    try { setShows(await adminMyShows(login.trim())); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(''); }
  };
  const pick = (id: number, sourceId: string | null) => setChoices((c) => ({ ...c, [id]: sourceId }));
  const send = async () => {
    if (!shows) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setErr('Enter your friend’s email in Queued.'); return; }
    const rows = msRows(shows, choices, email);
    if (!rows.length) { setErr('Nothing to send.'); return; }
    setErr(''); setBusy('send');
    try { const n = await storePending(rows, 'tv'); setSent(n); say(`Stored ${n} shows for ${email.trim()}.`); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(''); }
  };

  const c = shows ? msCounts(shows) : null;
  const open = shows ? msOpen(shows, choices) : [];
  const unclear = shows ? shows.filter((s) => !s.match && s.candidates.length > 0) : [];
  const missing = shows ? shows.filter((s) => !s.match && !s.candidates.length) : [];
  const going = shows ? shows.filter((s) => msSourceId(s, choices)).length : 0;

  return (
    <>
      <section className="panel stack"><div className="panel-head"><span>MyShows</span></div>
        <span className="muted small">A friend’s public MyShows profile: shows, statuses and ratings. They come in when your friend opens Queued, with nothing posted to the feed or Telegram. Shows already in their library are left as they are.</span>
        <label className="stack-0"><span className="muted tiny">MyShows nickname</span>
          <input className="text-input" value={login} onChange={(e) => { setLogin(e.target.value); setErr(''); }} placeholder="Nickname" autoCapitalize="off" autoCorrect="off" /></label>
        <label className="stack-0"><span className="muted tiny">Friend’s email in Queued</span>
          <input className="text-input" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErr(''); }} placeholder="name@example.com" autoCapitalize="off" /></label>
        <button className="btn primary" disabled={busy !== ''} onClick={load}>{busy === 'load' ? 'Loading… (about a minute)' : 'Load'}</button>
        {err && !shows && <p className="error" role="alert">{err}</p>}
      </section>

      {shows && c && <section className="panel stack"><div className="panel-head"><span>{shows.length} shows</span><span className="muted tiny">{c.rated} rated</span></div>
        <div className="adm-grid">
          <div className="adm-stat"><span className="adm-num">{c.by.finished}</span><span className="muted tiny">finished</span></div>
          <div className="adm-stat"><span className="adm-num">{c.by.watching}</span><span className="muted tiny">watching</span></div>
          <div className="adm-stat"><span className="adm-num">{c.by.later}</span><span className="muted tiny">plan to watch</span></div>
          <div className="adm-stat"><span className="adm-num">{c.by.cancelled}</span><span className="muted tiny">dropped</span></div>
        </div>
        <span className="small">✓ Found on TMDB: {c.found}{c.unclear > 0 && <> · <span className="ms-warn">pick by hand: {c.unclear}</span></>}{c.missing > 0 && <> · <span className="ms-bad">not found: {c.missing}</span></>}</span>
        <span className="muted tiny">Watching with no episodes seen goes to the plan. Ratings: 5 → 10 out of 10, 4 → Awesome, 3 → This is fine, 1–2 → Fucking filth.</span>
        <button className="link" onClick={() => setShowFound((v) => !v)}>{showFound ? 'Hide found shows' : 'Show found shows'}</button>
        {showFound && <div className="ms-list">{shows.filter((s) => s.match).map((s) => (
          <div key={s.id} className="ms-row">
            <span className="poster" style={{ width: 34, height: 50 }}>{s.match!.posterUrl && <img src={s.match!.posterUrl} alt="" />}</span>
            <span className="grow stack-0"><span className="small">{s.title} <span className="muted">· {s.match!.title} {s.match!.year ?? ''}</span></span>
              <span className="muted tiny">{MS_STATUS[s.status]} · {s.watched}/{s.total}{s.rating > 0 ? ' · ★ ' + s.rating : ''}</span></span>
            <button className="link danger" onClick={() => pick(s.id, s.id in choices && choices[s.id] === null ? s.match!.sourceId : null)}>{s.id in choices && choices[s.id] === null ? 'Put back' : 'Leave out'}</button>
          </div>
        ))}</div>}
      </section>}

      {unclear.length > 0 && <section className="panel stack"><div className="panel-head"><span>Pick by hand</span><span className="muted tiny">{open.length ? open.length + ' left' : 'done'}</span></div>
        {unclear.map((s) => (
          <div key={s.id} className="review">
            <strong className="small">{s.title} <span className="muted">· {s.original} {s.year ?? ''}</span></strong>
            <span className="muted tiny">{MS_STATUS[s.status]} · {s.watched}/{s.total}{s.rating > 0 ? ' · ★ ' + s.rating : ''}</span>
            <div className="cands">
              {s.candidates.map((h) => (
                <button key={h.sourceId} className={'cand' + (choices[s.id] === h.sourceId ? ' on' : '')} aria-pressed={choices[s.id] === h.sourceId} onClick={() => pick(s.id, h.sourceId)}>
                  <span className="poster" style={{ width: 46, height: 68 }}>{h.posterUrl && <img src={h.posterUrl} alt="" />}</span>
                  <span className="small">{h.title}<br /><span className="muted">{h.year ?? ''}</span></span>
                </button>
              ))}
              <button className={'cand skip' + (s.id in choices && choices[s.id] === null ? ' on' : '')} onClick={() => pick(s.id, null)}>Skip</button>
            </div>
          </div>
        ))}
      </section>}

      {missing.length > 0 && <section className="panel stack"><div className="panel-head"><span>Not found</span><span className="muted tiny">paste a TMDB link</span></div>
        {missing.map((s) => <MissingRow key={s.id} s={s} value={choices[s.id] ?? null} onPick={(id) => pick(s.id, id)} />)}
      </section>}

      {shows && <section className="panel stack">
        {sent !== null
          ? <span className="small">✓ Stored {sent} shows for {email.trim()}. They come in the next time your friend opens Queued (it can take a few minutes).</span>
          : <>
            {open.length > 0 && <span className="muted small">{open.length === 1 ? '1 unclear show is left out unless you pick it.' : open.length + ' unclear shows are left out unless you pick them.'}</span>}
            {err && <p className="error" role="alert">{err}</p>}
            <button className="btn primary" disabled={busy !== '' || going === 0} onClick={send}>{busy === 'send' ? 'Sending…' : `Send to your friend · ${going}`}</button>
          </>}
      </section>}
    </>
  );
}

function MissingRow({ s, value, onPick }: { s: MsShow; value: string | null; onPick: (sourceId: string | null) => void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <div className="review">
      <strong className="small">{s.title} <span className="muted">· {s.original} {s.year ?? ''}</span></strong>
      <span className="muted tiny">{MS_STATUS[s.status]} · {s.watched}/{s.total}{s.rating > 0 ? ' · ★ ' + s.rating : ''}{value ? ' · TMDB ' + value : ''}</span>
      <div className="row nowrap">
        <input className="text-input grow" value={text} onChange={(e) => { setText(e.target.value); setBad(false); }} placeholder="themoviedb.org/tv/… or its number" />
        <button className="btn sm" onClick={() => { const r = parseManualId(text); if (!r?.sourceId) { setBad(true); return; } onPick(r.sourceId); }}>Use</button>
        {value && <button className="link" onClick={() => { onPick(null); setText(''); }}>Clear</button>}
      </div>
      {bad && <span className="error tiny" role="alert">Paste a TMDB TV link or its number.</span>}
    </div>
  );
}
