/**
 * Maps measured ahead of time by scripts/bake-places.mjs and served by this site,
 * so a listed city draws without waiting for, or depending on, four servers that
 * are not ours. A typed city, or a file that does not answer, is measured live.
 *
 * Each file carries the cache key it was measured under: method version and centre.
 * Move a city or change a measurer (and its version) and the old file is ignored.
 */
import { PREPARED } from '../config/clusters'
import { timeoutSignal } from '../lib/request-timeout'

declare global { interface Window { __measureLive?: boolean } }

/** `form/walk/v2/14.35,46.23` for Kranj is `kranj/walk.json`, and a key that ends in
 *  a size of its own `…/buildings-500.json`; null for a place nobody prepared. */
export function placeFile(key: string): string | null {
  const [, part, , centre, side] = key.split('/')
  const city = PREPARED.find((c) => c.center.join() === centre)
  return city ? `/data/places/${city.id}/${part}${side ? `-${side}` : ''}.json` : null
}

/** `unpack` turns the file's body into what `live` answers. */
export async function prepared<T, P = T>(key: string, live: () => Promise<T>, unpack: (body: P) => T = (body) => body as unknown as T): Promise<T> {
  const file = placeFile(key)
  // The bake asks for the sources themselves, or it would copy its own last answer.
  if (file && !window.__measureLive) try {
    const res = await fetch(file, { signal: timeoutSignal(30_000) })
    const saved = (await res.json()) as { key: string; body: P }
    if (res.ok && saved.key === key) return unpack(saved.body)
  } catch { /* not there, or half there: measure it */ }
  return live()
}
