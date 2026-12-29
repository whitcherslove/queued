import { askConfirm, notify } from '../lib/dialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { Profile } from '../lib/profile';
import { saveIdentity } from '../lib/profile';
import IdentityEditor from '../components/IdentityEditor';
import { REACTIONS, setReaction, answerCoop, myCoopInvites, type CoopInvite, activityFeed, deleteActivity, answerRequest, dismissSuggestion, findByHandle, friendList, inviteUrl, myTitleIds, removeFriend, requestFriend, type Activity, type FriendRow, type MiniTitle } from '../lib/friends';
import { addToBacklog, loadItemLogs } from '../lib/remote';
import { TIERS } from '../lib/scores';
import { Poster } from '../components/Rows';
import ScoreRing from '../components/ScoreRing';
import TheirScore from '../components/TheirScore';
import PlatformIcon from '../components/PlatformIcon';
import FriendPage from './FriendPage';
import ShowCard from './ShowCard';
import MovieCard from './MovieCard';
import { useBackLayer } from '../lib/back';
import Avatar from '../components/Avatar';
import Tip from '../components/Tip';
import TelegramPanel from '../components/TelegramPanel';
import { IconBack, IconMenu } from '../components/Icons';

/** Friends: your invite link / QR, requests, suggestions from AppSheet, and your friends. */
export default function Friends({ profile, onProfile, onBack, onMenu, onOpenFriend }: {
  profile: Profile; onProfile: (p: Profile) => void; onBack?: () => void; onMenu?: () => void; onOpenFriend?: (f: FriendRow) => void;
}) {
  const [rows, setRows] = useState<FriendRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [qr, setQr] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [note, setNote] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState('');
  const [name, setName] = useState(profile.display_name ?? '');
  const [handle, setHandle] = useState(profile.handle ?? '');
  const [editMe, setEditMe] = useState(false);
  const [idErr, setIdErr] = useState('');
  const link = profile.invite_code ? inviteUrl(profile.invite_code) : '';
  const [tab, setTab] = useState<'activity' | 'people'>('activity');
  const [feed, setFeed] = useState<Activity[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [mine, setMine] = useState<Map<string, { id: string; section: string }>>(new Map());
  const [card, setCardState] = useState<{ id: string; section: string; logs?: unknown[] } | null>(null);
  const [opening, setOpening] = useState(false);
  const setCard = (c: { id: string; section: string } | null) => { if (!c) { setCardState(null); return; } setOpening(true); loadItemLogs(c.id).then((lg) => setCardState({ ...c, logs: lg })).catch(() => setCardState(c)).finally(() => setOpening(false)); };   // my own card, opened from Activity or a friend's page
  useBackLayer(!!card, () => setCard(null));
  const [picker, setPicker] = useState<string | null>(null);   // the event whose reaction picker is open
  // a title someone else has: if it's in my lists — open my card; if not — the sheet with "Add to Backlog"
  const openTitle = (t: MiniTitle & { section?: string; platform?: string | null; who?: string; label?: string | null; scale?: number }) => {
    const m = t.title_id ? mine.get(t.title_id) : undefined;
    if (m) { setTitleOpen(null); setCard(m); } else setTitleOpen(t);
  };
  const [friendOpen, setFriendOpen] = useState<string | null>(null);
  const [titleOpen, setTitleOpen] = useState<(MiniTitle & { section?: string; platform?: string | null; who?: string; label?: string | null; scale?: number }) | null>(null);
  const [delAsk, setDelAsk] = useState<Activity | null>(null);
  const press = useRef<number | null>(null);
  useBackLayer(!!titleOpen, () => setTitleOpen(null));
  useBackLayer(!!delAsk, () => setDelAsk(null));
  useEffect(() => { activityFeed().then(setFeed).catch(() => undefined).finally(() => setFeedLoading(false)); myTitleIds().then(setMine).catch(() => undefined); }, []);
  const tierOf = (id?: string | null) => TIERS.find((t) => t.id === id) ?? null;
  const ago = (iso: string) => { const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000); return m < 60 ? Math.max(1, m) + ' min' : m < 1440 ? Math.floor(m / 60) + ' h' : m < 10080 ? Math.floor(m / 1440) + ' d' : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const verb = (a: Activity) => {
    const what = a.section === 'tv' ? 'watching' : a.section === 'books' ? 'reading' : a.section === 'movies' ? 'watching' : 'playing';
    if (a.kind === 'started') return 'started ' + what;
    if (a.kind === 'dropped') return 'dropped';
    if (a.kind === 'season_rated') return 'rated ' + (a.seasons_label ?? 'a season') + ' of';
    if (a.kind === 'show_rated') return 'rated';
    return a.section === 'books' ? 'finished reading' : a.section === 'movies' ? 'watched' : a.section === 'tv' ? 'finished' : 'beat';
  };
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [coop, setCoop] = useState<CoopInvite[]>([]);
  useEffect(() => {
    const load = () => myCoopInvites().then(setCoop).catch(() => undefined);
    load();
    const onShow = () => { if (document.visibilityState === 'visible') load(); };   // came back to the app: new invites show up
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  const dayLabel = (iso: string) => { const d = new Date(iso); const t0 = new Date(); t0.setHours(0, 0, 0, 0); const diff = Math.round((t0.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
    return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }); };
  const days = useMemo(() => {
    const out: { key: string; label: string; blocks: { key: string; items: Activity[] }[] }[] = [];
    feed.forEach((a) => {
      const label = dayLabel(a.created_at);
      let day = out[out.length - 1]; if (!day || day.label !== label) { day = { key: label + a.id, label, blocks: [] }; out.push(day); }
      const last = day.blocks[day.blocks.length - 1];
      const near = last && last.items[0].user_id === a.user_id && Math.abs(new Date(last.items[last.items.length - 1].created_at).getTime() - new Date(a.created_at).getTime()) < 3600e3;
      if (near) last.items.push(a); else day.blocks.push({ key: 'g' + a.id, items: [a] });
    });
    return out;
  }, [feed]); // eslint-disable-line react-hooks/exhaustive-deps
  const react = async (a: Activity, emoji: string) => {
    const cur = a.reactions ?? []; const had = cur.find((r) => r.emoji === emoji);
    const on = !had?.mine;
    const next = on ? (had ? cur.map((r) => r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r) : [...cur, { emoji, count: 1, mine: true }])
      : cur.map((r) => r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r).filter((r) => r.count > 0);
    setFeed((f) => f.map((x) => x.id === a.id ? { ...x, reactions: next } : x));
    try { await setReaction(a.id, emoji, on); } catch { setFeed((f) => f.map((x) => x.id === a.id ? { ...x, reactions: cur } : x)); notify(navigator.onLine ? 'Couldn’t react — try again' : 'You’re offline'); }
  };
  const reactBar = (a: Activity) => {
    const used = (a.reactions ?? []).filter((r) => r.count > 0);
    const canAdd = !a.mine && !!a.title_id && !mine.has(a.title_id);
    return (
      <div className="react-wrap">
        <div className="react-bar">
          {used.map((r) => <button key={r.emoji} className={'react has' + (r.mine ? ' mine' : '')} aria-pressed={r.mine} aria-label={'React ' + r.emoji} onClick={() => react(a, r.emoji)}>{r.emoji}<span>{r.count}</span></button>)}
          <button className={'react add' + (picker === a.id ? ' open' : '')} aria-label="Add a reaction" aria-expanded={picker === a.id} onClick={() => setPicker(picker === a.id ? null : a.id)}>☺+</button>
        </div>
        {picker === a.id && <div className="react-picker" role="menu">
          {REACTIONS.map((e) => { const r = used.find((x) => x.emoji === e); return <button key={e} role="menuitem" className={'react-pick' + (r?.mine ? ' mine' : '')} onClick={() => { setPicker(null); react(a, e); }}>{e}</button>; })}
          {canAdd && <button className="react-pick add-bl" role="menuitem" onClick={() => { setPicker(null); react(a, '👀'); addTitle({ title_id: a.title_id, title: a.title, poster_url: a.poster_url, section: a.section, platform: a.platform }); }}>＋ To my Backlog</button>}
        </div>}
      </div>
    );
  };
  const hold = useRef<number | null>(null);
  const holdFor = (id: string) => ({
    onTouchStart: () => { hold.current = window.setTimeout(() => { setPicker(id); navigator.vibrate?.(10); }, 450); },
    onTouchMove: () => { if (hold.current) clearTimeout(hold.current); },
    onTouchEnd: () => { if (hold.current) clearTimeout(hold.current); },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setPicker(id); }
  });
  const feedRow = (a: Activity) => { const lead = (a.kind === 'finished' && a.show_tier) || a.tier; const tr = tierOf(lead); return (
              <div key={a.id} className={'feed-row' + (a.kind === 'finished' && lead ? ' big' : '') + (lead === 'ten' ? ' ten' : '')} {...holdFor(a.id)}
                onPointerDown={() => { if (!a.can_delete) return; press.current = window.setTimeout(() => setDelAsk(a), 550); }}
                onPointerUp={() => { if (press.current) clearTimeout(press.current); }} onPointerLeave={() => { if (press.current) clearTimeout(press.current); }}
                onContextMenu={(e) => { if (a.can_delete) { e.preventDefault(); setDelAsk(a); } }}>
                <button className={'feed-who' + (a.mine ? '' : ' tappable')} disabled={!!a.mine} onClick={() => setFriendOpen(a.user_id)} aria-label={(a.name ?? a.handle ?? 'Friend') + ' — open their page'}><Avatar url={a.avatar_url} email={a.handle ?? a.name ?? '?'} size={36} /></button>
                <div className="feed-body">
                  <span className="feed-line">
                    {a.mine ? <strong>You</strong> : <button className="who-link" onClick={() => setFriendOpen(a.user_id)}>{a.name || (a.handle ? '@' + a.handle : 'Friend')}</button>}{' '}
                    <button className="what-link" onClick={() => openTitle({ title_id: a.title_id, title: a.title, poster_url: a.poster_url, section: a.section, platform: a.platform, tier: a.tier, score: a.score, scale: (a as { scale?: number }).scale, who: a.mine ? 'You' : (a.name || (a.handle ? '@' + a.handle : 'Friend')), label: a.kind === 'season_rated' ? a.seasons_label : a.kind === 'show_rated' ? 'the whole show' : a.seasons_label })}>{verb(a)} <strong>{a.title}</strong>{(a.kind === 'finished' || a.kind === 'started') && a.seasons_label ? ' · ' + a.seasons_label : ''}{a.kind === 'finished' && a.show_tier && !a.show_single ? ' — and the whole series' : ''}{a.kind === 'show_rated' ? ' (the whole show)' : ''}{a.coop_names?.filter(Boolean).length ? ' with ' + a.coop_names.filter(Boolean).join(', ') : ''}</button>
                  </span>
                  <button className="feed-meta as-btn" onClick={() => openTitle({ title_id: a.title_id, title: a.title, poster_url: a.poster_url, section: a.section, platform: a.platform, tier: a.tier, score: a.score, scale: (a as { scale?: number }).scale, who: a.mine ? 'You' : (a.name || (a.handle ? '@' + a.handle : 'Friend')), label: a.kind === 'season_rated' ? a.seasons_label : a.kind === 'show_rated' ? 'the whole show' : a.seasons_label })}>{a.kind === 'finished' && a.show_tier
                      // the last season of an ended show: the season's rating and the whole series' (a one-season show: just the series)
                      ? <span className="feed-takes">
                          {!a.show_single && tierOf(a.tier) && <span className="feed-take"><span className="muted tiny">Season</span><span className="tier-under" style={{ background: tierOf(a.tier)!.color }}>{tierOf(a.tier)!.label}</span>{a.score != null && <TheirScore value={Number(a.score)} theirs={(a as { scale?: number }).scale} mine={profile.settings.scale ?? 5} size={22} fontSize={9} />}</span>}
                          <span className="feed-take"><span className="muted tiny">Series</span>{tierOf(a.show_tier) && <span className="tier-under" style={{ background: tierOf(a.show_tier)!.color }}>{tierOf(a.show_tier)!.label}</span>}{a.show_score != null && <TheirScore value={Number(a.show_score)} theirs={(a as { scale?: number }).scale} mine={profile.settings.scale ?? 5} size={22} fontSize={9} />}</span>
                        </span>
                      : <>{tierOf(a.tier) && <span className="tier-under" style={{ background: tierOf(a.tier)!.color }}>{tierOf(a.tier)!.label}</span>}{a.score != null && <TheirScore value={a.score == null ? null : Number(a.score)} theirs={(a as { scale?: number }).scale} mine={profile.settings.scale ?? 5} size={22} fontSize={9} />}</>}{a.kind === 'dropped' && <span className="tier-under none">Dropped</span>}
                    {a.platform && ['console', 'pc', 'retro'].includes(a.section) && <PlatformIcon k={a.platform} size={10} />}<span className="muted tiny">{ago(a.created_at)}</span></button>
                  {reactBar(a)}
                </div>
                <Poster t={{ title: a.title, poster_url: a.poster_url }} w={a.kind === 'finished' && a.tier ? 52 : 40} h={a.kind === 'finished' && a.tier ? 76 : 58} />
              </div>
  ); };
  const addTitle = async (t: MiniTitle & { section?: string; platform?: string | null }) => {
    if (!t.title_id || !t.section) return;
    try { await addToBacklog(t.title_id, t.section as never, 0, (['console', 'pc', 'retro'].includes(t.section) ? { platform: t.platform ?? null } : t.section === 'books' ? { format: 'paper' } : {}) as never); notify('Added to your Backlog ✓'); myTitleIds().then(setMine).catch(() => undefined); setNote('Added to your Backlog.'); }
    catch { notify(navigator.onLine ? 'Couldn’t add it — try again' : 'You’re offline — nothing was added'); }
    setTitleOpen(null);
  };

  const load = useCallback(async () => { try { setRows(await friendList()); } catch { setNote('Couldn’t load your friends. Try again.'); } setLoading(false); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (link) QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#111111', light: '#ffffff' } }).then(setQr).catch(() => undefined); }, [link]);

  const friends = rows.filter((r) => r.kind === 'friend' && r.status === 'accepted');
  const incoming = rows.filter((r) => r.kind === 'friend' && r.status === 'pending' && r.incoming);
  const sent = rows.filter((r) => r.kind === 'friend' && r.status === 'pending' && !r.incoming);
  const suggested = rows.filter((r) => r.kind === 'suggestion');
  const label = (r: { name: string | null; handle: string | null }) => r.name || (r.handle ? '@' + r.handle : 'Someone');
  const act = (key: string, fn: () => Promise<void>, done?: string) => async () => { setBusy(key); try { await fn(); if (done) setNote(done); await load(); } catch (e) { setNote((e as Error).message || 'Something went wrong.'); } setBusy(''); };

  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: 'Queued', text: 'Be my friend on Queued', url: link }); else { await navigator.clipboard.writeText(link); setNote('Link copied.'); } }
    catch { /* cancelled */ }
  };
  const needsId = !profile.display_name && !profile.handle;

  return (
    <div className="app section-in">
      <header className="top"><div className="title-row">
        {onBack ? <button className="icon-btn" aria-label="Back" onClick={onBack}><IconBack /></button> : <button className="icon-btn" aria-label="Open menu" onClick={onMenu}><IconMenu /></button>}
        <div className="title-block"><h1 className="section-title">Friends</h1><span className="muted small">{friends.length ? friends.length + (friends.length === 1 ? ' friend' : ' friends') : 'Watch, play and read together'}</span></div>
      </div></header>
      <main className="content home">
        <div className="seg" role="tablist"><button role="tab" aria-selected={tab === 'activity'} className={tab === 'activity' ? 'on' : ''} onClick={() => setTab('activity')}>Activity</button><button role="tab" aria-selected={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>People{incoming.length + coop.length ? ' · ' + (incoming.length + coop.length) : ''}</button></div>
        {tab === 'activity' && <>
          {feedLoading ? <div className="card-wait"><span className="spinner" aria-hidden="true" /></div>
            : !feed.length ? <div className="empty">{friends.length ? 'Nothing from your friends yet. When they start, finish or rate something, it shows up here.' : 'Add friends to see what they watch, play and read.'}</div>
            : <section className="panel feed"><span className="muted tiny feed-hint">Tap a name to see their page</span>
              {days.map((d) => (
                <div key={d.key} className="feed-day">
                  <span className="feed-day-label">{d.label}</span>
                  {d.blocks.map((b) => b.items.length >= 3 && !openGroups.has(b.key) ? (
                    <button key={b.key} className="feed-group" onClick={() => setOpenGroups(new Set([...openGroups, b.key]))}>
                      <Avatar url={b.items[0].avatar_url} email={b.items[0].handle ?? b.items[0].name ?? '?'} size={36} />
                      <span className="grow stack-0"><span className="feed-line"><strong>{b.items[0].mine ? 'You' : (b.items[0].name || (b.items[0].handle ? '@' + b.items[0].handle : 'Friend'))}</strong> · {b.items.length} updates</span>
                        <span className="feed-strip">{b.items.slice(0, 6).map((x) => <Poster key={x.id} t={{ title: x.title, poster_url: x.poster_url }} w={26} h={38} />)}{b.items.length > 6 && <span className="muted tiny">+{b.items.length - 6}</span>}</span></span>
                      <span className="link">Show</span>
                    </button>
                  ) : b.items.length >= 3 ? (
                    <div key={b.key} className="feed-open">
                      {b.items.map((a) => feedRow(a))}
                      <button className="link left feed-fold" onClick={() => { const n = new Set(openGroups); n.delete(b.key); setOpenGroups(n); }}>Show less</button>
                    </div>
                  ) : b.items.map((a) => feedRow(a)))}
                </div>
              ))}</section>}
        </>}
        {tab === 'people' && <>
        {coop.length > 0 && <section className="panel">
          <div className="panel-head"><span>Played together</span><span className="count-badge">{coop.length}</span></div>
          {coop.map((c) => (
            <div key={c.id} className="friend-row">
              <Poster t={{ title: c.title, poster_url: c.poster_url }} w={34} h={50} />
              <span className="grow stack-0"><span className="small"><strong>{c.from_name || 'A friend'}</strong> says you {c.playing ? 'are playing' : 'played'} <strong>{c.title}</strong> together</span>
                <span className="muted tiny">{[c.platform ? c.platform.toUpperCase() : '', c.finished_at ? 'finished ' + new Date(c.finished_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''].filter(Boolean).join(' · ')}</span></span>
              <button className="btn sm" onClick={async () => { await answerCoop(c.id, false).catch(() => undefined); setCoop(coop.filter((x) => x.id !== c.id)); }}>Not me</button>
              <button className="btn primary sm" onClick={async () => { try { await answerCoop(c.id, true); setCoop(coop.filter((x) => x.id !== c.id)); setNote('Added to Playing — finish and rate it whenever you like.'); } catch (e) { setNote((e as Error).message); } }}>Add to Playing</button>
            </div>
          ))}
        </section>}
        {/* who you are for friends: one line (Edit opens it); open by itself when there's no name yet */}
        <section className="panel">
          {needsId || editMe ? <>
            <div className="panel-head"><span>How friends see you</span>{!needsId && <button className="link" onClick={() => setEditMe(false)}>Done</button>}</div>
            <IdentityEditor profile={profile} onProfile={onProfile} onSaved={() => { setEditMe(false); setNote('Saved.'); }} />
            {needsId && <span className="muted small">Add a name or @handle so friends know it’s you.</span>}
          </> : <div className="row nowrap">
            <Avatar url={profile.avatar_url} email={profile.email} size={36} />
            <span className="grow small"><strong>{profile.display_name || 'You'}</strong>{profile.handle ? <span className="muted"> · @{profile.handle}</span> : null}</span>
            <button className="link" onClick={() => setEditMe(true)}>Edit</button>
          </div>}
        </section>

        {/* invite */}
        <section className="panel">
          <div className="panel-head"><span>Invite a friend</span></div>
          <span className="muted small">Send this link. When they open it and sign in, you’re friends.</span>
          <div className="row nowrap">
            <button className="btn primary grow" disabled={!link} onClick={share}>Share invite link</button>
            <button className="btn" disabled={!qr} onClick={() => setShowQr(!showQr)}>{showQr ? 'Hide QR' : 'QR code'}</button>
          </div>
          {showQr && qr && <img className="qr-img" src={qr} alt="Invite QR code" />}
          <div className="row nowrap">
            <input className="text-input grow" placeholder="Or add by @handle" value={find} onChange={(e) => setFind(e.target.value)} autoCapitalize="none" aria-label="Find by @handle" />
            <button className="btn" disabled={!find.trim() || busy === 'find'} onClick={act('find', async () => {
              const who = await findByHandle(find.trim()); if (!who) throw new Error('No one with that @handle.');
              await requestFriend(profile.id, who.id); setFind('');
            }, 'Request sent.')}>Add</button>
          </div>
        </section>

        {note && <p className="notice" role="status" onClick={() => setNote('')}>{note}</p>}

        {incoming.length > 0 && <section className="panel">
          <div className="panel-head"><span>Requests</span><span className="count-badge">{incoming.length}</span></div>
          {incoming.map((r) => (
            <div key={r.id!} className="friend-row"><Avatar url={r.avatar_url} email={r.handle ?? r.name ?? '?'} size={40} />
              <span className="grow stack-0"><strong>{label(r)}</strong>{r.handle && r.name && <span className="muted small">@{r.handle}</span>}</span>
              <button className="btn sm" disabled={!!busy} onClick={act('n' + r.id, () => answerRequest(r.id!, false))}>Decline</button>
              <button className="btn primary sm" disabled={!!busy} onClick={act('y' + r.id, () => answerRequest(r.id!, true), 'You’re friends now.')}>Accept</button>
            </div>
          ))}
        </section>}

        {suggested.length > 0 && <section className="panel">
          <div className="panel-head"><span>From AppSheet</span></div>
          <span className="muted small">They moved your old lists here. Add them as a friend?</span>
          {suggested.map((r) => (
            <div key={r.other} className="friend-row"><Avatar url={r.avatar_url} email={r.handle ?? r.name ?? '?'} size={40} />
              <span className="grow stack-0"><strong>{label(r)}</strong>{r.handle && r.name && <span className="muted small">@{r.handle}</span>}</span>
              <button className="btn sm" disabled={!!busy} onClick={act('d' + r.other, () => dismissSuggestion(profile.id, r.other))}>Not now</button>
              <button className="btn primary sm" disabled={!!busy} onClick={act('a' + r.other, () => requestFriend(profile.id, r.other), 'Request sent.')}>Add</button>
            </div>
          ))}
        </section>}

        <section className="panel">
          <div className="panel-head"><span>Your friends</span>{friends.length > 0 && <span className="count-badge">{friends.length}</span>}</div>
          {loading ? <span className="muted small">Loading…</span> : !friends.length ? <span className="muted small">No friends yet — share your invite link.</span> : friends.map((r) => (
            <div key={r.id!} className="friend-row">
              <button className="friend-open" onClick={() => { onOpenFriend?.(r); setFriendOpen(r.other); }}><Avatar url={r.avatar_url} email={r.handle ?? r.name ?? '?'} size={40} />
                <span className="grow stack-0"><strong>{label(r)}</strong>{r.handle && r.name && <span className="muted small">@{r.handle}</span>}</span></button>
              <button className="link danger" disabled={!!busy} onClick={act('r' + r.id, async () => { if (await askConfirm('Remove ' + label(r) + ' from friends?')) await removeFriend(r.id!); })}>Remove</button>
            </div>
          ))}
          {sent.length > 0 && <span className="muted small">Waiting for: {sent.map(label).join(', ')}</span>}
        </section>
        <TelegramPanel profile={profile} onProfile={onProfile} friends={rows} />
        </>}
      </main>
      <Tip id="friends" />
      {delAsk && <div className="sheet-wrap">
        <button className="sheet-scrim" aria-label="Close" onClick={() => setDelAsk(null)} />
        <div className="sheet" role="dialog" aria-label="Delete from the feed">
          <strong className="sheet-title">Delete from the feed?</strong>
          <span className="muted small">{(delAsk.mine ? 'Your' : (delAsk.name || 'This')) + ' “' + delAsk.title + '” event disappears from everyone’s feed. Nothing in the lists changes.'}</span>
          <div className="row nowrap"><button className="btn grow" onClick={() => setDelAsk(null)}>Cancel</button>
            <button className="btn danger grow" onClick={async () => { const d = delAsk; setDelAsk(null); try { await deleteActivity(d.id); setFeed((f) => f.filter((x) => x.id !== d.id)); } catch { setNote('Couldn’t delete it.'); } }}>Delete</button></div>
        </div>
      </div>}
      {opening && <div className="opening-veil" aria-hidden="true"><span className="spinner" /></div>}
      {card && <div className="card-layer">{card.section === 'tv'
        ? <ShowCard key={card.id} itemId={card.id} initial={null} settings={profile.settings} topPos={0} onClose={() => setCard(null)} onChanged={() => undefined} />
        : <MovieCard key={card.id} game={['console', 'pc', 'retro'].includes(card.section)} book={card.section === 'books'} itemId={card.id} initial={null} initialLogs={card.logs as never} settings={profile.settings} backlogCount={0} onClose={() => setCard(null)} onChanged={() => undefined} onOpenOther={(id) => setCard({ id, section: card.section })} />}</div>}
      {friendOpen && <FriendPage id={friendOpen} onClose={() => setFriendOpen(null)} onTitle={(t) => openTitle(t)} />}
      {titleOpen && <div className="sheet-wrap over-page">
        <button className="sheet-scrim" aria-label="Close" onClick={() => setTitleOpen(null)} />
        <div className="sheet" role="dialog" aria-label={titleOpen.title}>
          <div className="action-head"><Poster t={{ title: titleOpen.title, poster_url: titleOpen.poster_url }} w={52} h={76} /><span className="stack-sm"><strong>{titleOpen.title}</strong>{titleOpen.label && <span className="muted small">{titleOpen.label}</span>}</span></div>
          {(titleOpen.tier || titleOpen.score != null) && <div className="row nowrap their-rate"><span className="muted small grow">{titleOpen.who ?? 'Their'} rating</span>
            {tierOf(titleOpen.tier) && <span className="tier-under" style={{ background: tierOf(titleOpen.tier)!.color }}>{tierOf(titleOpen.tier)!.label}</span>}
            {titleOpen.score != null && <TheirScore value={Number(titleOpen.score)} theirs={titleOpen.scale ?? profile.settings.scale ?? 5} mine={profile.settings.scale ?? 5} size={34} fontSize={12} />}</div>}
          {titleOpen.title_id && mine.has(titleOpen.title_id) ? <button className="btn primary" onClick={() => { setCard(mine.get(titleOpen.title_id!)!); setTitleOpen(null); }}>Open my card</button>
            : titleOpen.title_id && titleOpen.section ? <button className="btn primary" onClick={() => addTitle(titleOpen)}>Add to Backlog</button> : null}
          <button className="btn" onClick={() => setTitleOpen(null)}>Close</button>
        </div>
      </div>}
    </div>
  );
}
