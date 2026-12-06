import { useEffect, useRef, useState } from 'react';
import { serverReachable } from '../lib/supabase';

/**
 * A red bar on top while there's no connection: changes can't be saved until it's back.
 * The phone's "offline" flag can stay stuck after the app wakes up, so the bar checks the server itself:
 * when you come back to the app, and every few seconds while it's showing.
 */
export default function OfflineBar() {
  const [off, setOff] = useState(false);
  const offNow = useRef(off); offNow.current = off;
  useEffect(() => {
    let alive = true;
    const check = async () => { const ok = await serverReachable(); if (alive) setOff(!ok); };
    const goneOff = () => { setOff(true); void check(); };
    // back in the app: re-check only if the bar is up or the phone says offline (no flashing bar while it wakes up)
    const back = () => { if (document.visibilityState === 'visible' && (offNow.current || !navigator.onLine)) void check(); };
    if (!navigator.onLine) void check();
    window.addEventListener('online', back); window.addEventListener('offline', goneOff);
    document.addEventListener('visibilitychange', back); window.addEventListener('pageshow', back); window.addEventListener('focus', back);
    return () => {
      alive = false;
      window.removeEventListener('online', back); window.removeEventListener('offline', goneOff);
      document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', back); window.removeEventListener('focus', back);
    };
  }, []);
  useEffect(() => {
    if (!off) return;
    const id = window.setInterval(async () => { if (await serverReachable()) setOff(false); }, 3000);
    return () => window.clearInterval(id);
  }, [off]);
  return off ? <div className="offline-bar" role="status">Offline — changes won’t save until you’re back online</div> : null;
}
