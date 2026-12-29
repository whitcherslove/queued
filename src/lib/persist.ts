// What you saw last time, kept on this device, so the app opens at once on it while fresh data loads.
// IndexedDB (lists can be large), one entry per key, scoped to the signed-in person. Best effort: any failure → no cache.
// Bump SCHEMA when the shape of a cached screen changes — older entries are then simply ignored.

const DB = 'queued-cache';
const STORE = 'kv';
const SCHEMA = 1;
let scope = '';
let dbP: Promise<IDBDatabase | null> | null = null;

/** Whose cache: set when someone signs in, cleared on sign-out. */
export function setPersistScope(uid: string | null) { scope = uid ?? ''; }

function db(): Promise<IDBDatabase | null> {
  if (dbP) return dbP;
  dbP = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbP;
}

const fullKey = (key: string) => scope + ':' + SCHEMA + ':' + key;

export async function readCache<T>(key: string): Promise<T | null> {
  if (!scope) return null;
  const k = fullKey(key);
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(k);
      r.onsuccess = () => resolve((r.result as T | undefined) ?? null);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Saved a moment later (one write per burst of changes). */
export function writeCache(key: string, value: unknown) {
  if (!scope) return;
  const k = fullKey(key);
  const old = timers.get(k); if (old) clearTimeout(old);
  timers.set(k, setTimeout(async () => {
    timers.delete(k);
    const d = await db();
    if (!d) return;
    try { d.transaction(STORE, 'readwrite').objectStore(STORE).put(value, k); } catch { /* full or blocked: skip */ }
  }, 800));
}

/** Sign-out: nothing of yours stays on the device. */
export async function clearCache() {
  timers.forEach((t) => clearTimeout(t)); timers.clear();
  const d = await db();
  if (!d) return;
  try { d.transaction(STORE, 'readwrite').objectStore(STORE).clear(); } catch { /* ignore */ }
}
