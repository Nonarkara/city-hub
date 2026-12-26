/**
 * Bounded persistent IndexedDB cache layered under in-memory `cachedFetch`.
 *
 * Turns slow 60-second 6-city reloads (Overture building/street tiles + Space
 * Syntax) into near-instant restores while degrading silently in Node tests,
 * private browsing, or quota-limited environments.
 */
import { cachedFetch, invalidateCache } from './cached-fetch'

const DB_NAME = 'city-hub-form-cache'
const DB_VERSION = 1
const STORE_NAME = 'entries'
export const DEFAULT_MAX_ENTRIES = 32

export interface StoredCacheRecord<T = unknown> {
  key: string
  data: T
  storedAt: number
}

/** Pure LRU eviction selector: returns keys that should be dropped. */
export function evictOldEntries(
  entries: Array<{ key: string; storedAt: number }>,
  maxEntries = DEFAULT_MAX_ENTRIES,
): string[] {
  if (maxEntries <= 0) return entries.map((e) => e.key)
  if (entries.length <= maxEntries) return []
  return [...entries]
    .sort((a, b) => b.storedAt - a.storedAt)
    .slice(maxEntries)
    .map((e) => e.key)
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null)
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'key' })
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return dbPromise
}

async function readPersistent<T>(key: string, ttlMs: number): Promise<T | undefined> {
  const db = await openDb()
  if (!db) return undefined
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => {
        const rec = req.result as StoredCacheRecord<T> | undefined
        if (!rec || Date.now() - rec.storedAt >= ttlMs) resolve(undefined)
        else resolve(rec.data)
      }
      req.onerror = () => resolve(undefined)
    } catch {
      resolve(undefined)
    }
  })
}

async function writePersistent<T>(key: string, data: T, maxEntries = DEFAULT_MAX_ENTRIES): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      store.put({ key, data, storedAt: Date.now() } satisfies StoredCacheRecord<T>)
      const allReq = store.getAll()
      allReq.onsuccess = () => {
        const all = (allReq.result as StoredCacheRecord[]) ?? []
        const drop = evictOldEntries(all, maxEntries)
        for (const k of drop) store.delete(k)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function deletePersistentKey(key: string): Promise<void> {
  invalidateCache(key)
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

export function persistentCachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs: number,
  maxEntries = DEFAULT_MAX_ENTRIES,
): Promise<T> {
  return cachedFetch(
    key,
    async () => {
      const hit = await readPersistent<T>(key, ttlMs)
      if (hit !== undefined) return hit
      const fresh = await fetcher()
      void writePersistent(key, fresh, maxEntries)
      return fresh
    },
    ttlMs,
  )
}
