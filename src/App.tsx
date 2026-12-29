import Crash from './components/Crash';
import OfflineBar from './components/OfflineBar';
import DialogHost from './components/DialogHost';
import { Brand } from './components/Logo';
import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from './lib/supabase';
import { clearCache, setPersistScope } from './lib/persist';
import { applyTheme, DEFAULT_SETTINGS, Settings } from './lib/theme';
import { loadProfile, Profile, saveSettings } from './lib/profile';
import Login from './screens/Login';
import Shell from './screens/Shell';
import { acceptInvite } from './lib/friends';
const hasInvite = () => { try { return !!localStorage.getItem('queued.invite') || new URLSearchParams(window.location.search).has('invite'); } catch { return false; } };
import { ackPending, claimPending, groupGameRows, groupRows, groupTvRows, importGroups } from './lib/importer';


// the profile you had last time (small: kept in localStorage, read at once — no flash of the default theme)
const PROFILE_KEY = 'queued.profile.v1';
function readProfileCache(uid: string): Profile | null {
  try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null') as Profile | null; return p && p.id === uid && p.settings ? p : null; } catch { return null; }
}
function writeProfileCache(p: Profile) { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* ignore */ } }

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [claiming, setClaiming] = useState('');
  const [friendNote, setFriendNote] = useState('');

  // an invite link (…/?invite=CODE): remember the code (also through signing in), then clean the address
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('invite');
    if (code) { try { localStorage.setItem('queued.invite', code); } catch { /* ignore */ } window.history.replaceState(null, '', window.location.pathname); }
  }, []);
  // signed in with an invite waiting → become friends
  useEffect(() => {
    if (!profile) return;
    let code: string | null = null; try { code = localStorage.getItem('queued.invite'); } catch { /* ignore */ }
    if (!code) return;
    try { localStorage.removeItem('queued.invite'); } catch { /* ignore */ }
    acceptInvite(code).then((who) => setFriendNote('🎉 You and ' + (who.name || (who.handle ? '@' + who.handle : 'your friend')) + ' are friends now. Find them in Friends.'))
      .catch((e) => { const m = (e as Error).message || ''; setFriendNote(/own invite/i.test(m) ? 'That’s your own invite link — send it to a friend.' : /not valid/i.test(m) ? 'This invite link doesn’t work any more. Ask for a new one.' : 'Couldn’t use the invite: ' + m); });
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps


  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // bring in rows someone imported for you. Automatic: at most once a day per device.
  // forced (Profile → Import lists → Check now): right away, says so when nothing is waiting.
  const claimBusy = useRef(false);
  const claim = (pid: string, force: boolean) => {
    const claimKey = 'queued.claimedAt.' + pid;
    let lastClaim = 0; try { lastClaim = Number(localStorage.getItem(claimKey) || 0); } catch { /* ignore */ }
    if (claimBusy.current || (!force && Date.now() - lastClaim <= 20 * 3600e3)) return;
    claimBusy.current = true;
    if (force) setClaiming('Checking…');
    claimPending().then(async ({ ids, movies, tv, games }) => {
      if (!movies.length && !tv.length && !games.length) {
        try { localStorage.setItem(claimKey, String(Date.now())); } catch { /* ignore */ }
        claimBusy.current = false;
        if (force) { setClaiming('Nothing waiting for you.'); setTimeout(() => setClaiming(''), 2500); }
        return;
      }
      const mg = groupRows(movies), tg = groupTvRows(tv), gg = groupGameRows(games);
      setClaiming(`Bringing in ${mg.length + tg.length + gg.length} titles…`);
      // already-imported titles are skipped, so if this gets interrupted it simply continues next time
      if (mg.length) await importGroups(mg);
      if (tg.length) await importGroups(tg);
      if (gg.length) await importGroups(gg);
      await ackPending(ids);   // only now the server forgets these rows
      try { localStorage.setItem(claimKey, String(Date.now())); } catch { /* ignore */ }
      setClaiming(''); window.location.reload();
    }).catch(() => { claimBusy.current = false; setClaiming(force ? 'Couldn’t check — try again.' : ''); if (force) setTimeout(() => setClaiming(''), 2500); });
  };
  useEffect(() => {
    const on = () => { if (profile) claim(profile.id, true); };
    window.addEventListener('queued:claim', on);
    return () => window.removeEventListener('queued:claim', on);
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!session) {
      // signed out: nothing of yours stays on this device
      if (profile) { setPersistScope(null); clearCache(); try { localStorage.removeItem(PROFILE_KEY); } catch { /* ignore */ } }
      setProfile(null); applyTheme(DEFAULT_SETTINGS); return;
    }
    const uid = session.user.id;
    setPersistScope(uid);
    // open at once with what you had last time (theme, sections, settings); the fresh profile replaces it in a moment
    const cached = readProfileCache(uid);
    if (cached && !profile) { setProfile(cached); applyTheme(cached.settings); }
    loadProfile(uid, session.user.email ?? '')
      .then((p) => { setProfile(p); applyTheme(p.settings); writeProfileCache(p);
        // rows saved for you by someone's import (AppSheet, MyShows): checked at most once a day per device
        claim(p.id, false);
      })
      .catch(() => {
        if (cached) return;   // offline: keep what you had
        const p = { id: uid, email: session.user.email ?? '', avatar_url: null, settings: DEFAULT_SETTINGS };
        setProfile(p); applyTheme(p.settings);
      });
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateSettings = (s: Settings) => {
    if (!profile) return;
    const p = { ...profile, settings: s };
    setProfile(p); writeProfileCache(p);
    applyTheme(s);
    saveSettings(profile.id, s).catch(() => undefined);
  };

  if (!supabaseConfigured) {
    return (
      <main className="center-screen">
        <Brand size={84} />
        <p className="muted">Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env.local (or to Vercel) and reload.</p>
      </main>
    );
  }
  if (!ready) return <main className="center-screen"><Brand size={132} animated /></main>;
  if (!session) return <>{hasInvite() && <div className="invite-banner" role="status">👋 You’ve been invited to Queued. Sign in — you’ll be friends right after.</div>}<Login /></>;
  if (!profile) return <main className="center-screen"><Brand size={132} animated /></main>;
  return <><DialogHost /><OfflineBar />{claiming && <div className="toast" role="status">{claiming}</div>}{friendNote && <div className="sheet-wrap invite-result"><button className="sheet-scrim" aria-label="Close" onClick={() => setFriendNote('')} /><div className="sheet" role="dialog" aria-label="Invite"><strong className="sheet-title">Invite</strong><span>{friendNote}</span><button className="btn primary" onClick={() => setFriendNote('')}>OK</button></div></div>}<Crash><Shell profile={profile} onProfile={(p) => { setProfile(p); writeProfileCache(p); }} onSettings={updateSettings} /></Crash></>;
}
