import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);

/**
 * After the app has sat in the background (iPhone especially), the first requests can hang on a dead connection
 * for a long time. Database and sign-in requests get a time limit; a read that times out is tried once more on a
 * fresh connection. Server functions (AI, Steam, …) are left alone — they can legitimately take a while.
 */
const timedFetch: typeof fetch = async (input, init) => {
  const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!/\/(rest|auth)\/v1\//.test(u)) return fetch(input, init);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const attempt = (ms: number) => {
    const ctl = new AbortController();
    const outer = init?.signal;
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener('abort', () => ctl.abort(), { once: true }); }
    const timer = setTimeout(() => ctl.abort(), ms);
    return fetch(input, { ...init, signal: ctl.signal }).finally(() => clearTimeout(timer));
  };
  try { return await attempt(method === 'GET' || method === 'HEAD' ? 12000 : 25000); }
  catch (e) {
    if ((method === 'GET' || method === 'HEAD') && !init?.signal?.aborted) return attempt(15000);
    throw e;
  }
};

export const supabase = createClient(url || 'https://placeholder.supabase.co', key || 'placeholder', {
  auth: { persistSession: true, autoRefreshToken: true },
  global: { fetch: timedFetch }
});

/** Is the server actually reachable? (navigator.onLine can be stale after the app wakes up) */
export async function serverReachable(): Promise<boolean> {
  if (!url || !key) return navigator.onLine;
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 5000);
  try { const r = await fetch(url + '/auth/v1/health', { headers: { apikey: key }, cache: 'no-store', signal: ctl.signal }); return r.ok || r.status < 500; }
  catch { return false; }
  finally { clearTimeout(timer); }
}
