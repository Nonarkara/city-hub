/** Space syntax for the central square of any city: streets from Overture Maps
 *  (OpenStreetMap), measured by lib/space-syntax.ts. */
import type { CityConfig } from '../config/cities'
import { persistentCachedFetch } from '../lib/persistent-cache'
import { RADIUS_M, type CitySyntax, type measureSyntax } from '../lib/space-syntax'
import { FORM_WINDOW_M, TILE_ZOOM, queue } from './city-form'
import { readStreets } from './city-walk'

export type { CitySyntax }
/** A street at the edge has its neighbours too, or the edge would look quiet. */
const SIDE_M = FORM_WINDOW_M + 2 * RADIUS_M

/** Eight cities at once would be eight threads; a phone runs out of memory. */
const line = queue(2)

/** Seconds of work a city, off the main thread. */
const measure = (...args: Parameters<typeof measureSyntax>) => new Promise<CitySyntax>((resolve, reject) => {
  const worker = new Worker(new URL('../lib/space-syntax.worker.ts', import.meta.url), { type: 'module' })
  const end = (settle: () => void) => { clearTimeout(hung); worker.terminate(); settle() }
  const hung = setTimeout(() => end(() => reject(new Error('The streets took too long to measure'))), 120_000)
  worker.onmessage = ({ data }: MessageEvent<CitySyntax>) => end(() => resolve(data))
  worker.onerror = (e) => end(() => reject(new Error(e.message || 'The streets could not be measured')))
  worker.postMessage(args)
})

export function fetchCitySyntax(city: Pick<CityConfig, 'center'>): Promise<CitySyntax> {
  return persistentCachedFetch(`form/syntax/v1/${city.center.join()}`, async () => {
    const { tiles, release } = await readStreets(city.center, SIDE_M, false)
    return line(() => measure(tiles, city.center, SIDE_M, TILE_ZOOM, release))
  }, 86_400_000)
}
