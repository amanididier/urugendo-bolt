/**
 * Small client cache for stable lookup data (branch catalog, route metadata).
 * Keeps a memory copy for fast navigation and a TTL-limited local copy so the
 * agency PWA can paint stable metadata immediately after a restart/offline open.
 * Do not persist passenger records, payment data, or other sensitive booking data.
 */

interface CacheEntry<T> {
  data: T;
  expiry: number;
}

const STORAGE_PREFIX = "urugendo:cache:v1:";
const memoryCache = new Map<string, CacheEntry<any>>();

function readPersistent<T>(key: string): CacheEntry<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    if (!entry || typeof entry.expiry !== "number" || Date.now() > entry.expiry) {
      window.localStorage.removeItem(STORAGE_PREFIX + key);
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

/** Get a cached item if it exists and has not expired. */
export function getCache<T>(key: string): T | null {
  const memoryEntry = memoryCache.get(key);
  if (memoryEntry && Date.now() <= memoryEntry.expiry) {
    return memoryEntry.data as T;
  }
  if (memoryEntry) memoryCache.delete(key);

  const persisted = readPersistent<T>(key);
  if (!persisted) return null;
  memoryCache.set(key, persisted);
  return persisted.data;
}

/** Set cache with a TTL (default 30 seconds). */
export function setCache<T>(key: string, data: T, ttlMs: number = 30000): void {
  const entry: CacheEntry<T> = { data, expiry: Date.now() + ttlMs };
  memoryCache.set(key, entry);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
    } catch {
      // Storage may be full or disabled; memory caching still works.
    }
  }
}

/** Clear one cached item or all Urugendo cache entries. */
export function clearCache(key?: string): void {
  if (key) {
    memoryCache.delete(key);
    if (typeof window !== "undefined") {
      try { window.localStorage.removeItem(STORAGE_PREFIX + key); } catch {}
    }
    return;
  }

  memoryCache.clear();
  if (typeof window !== "undefined") {
    try {
      const keysToRemove: string[] = [];
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const storageKey = window.localStorage.key(index);
        if (storageKey?.startsWith(STORAGE_PREFIX)) keysToRemove.push(storageKey);
      }
      keysToRemove.forEach((storageKey) => window.localStorage.removeItem(storageKey));
    } catch {}
  }
}
