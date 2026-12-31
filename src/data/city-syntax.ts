/** Space syntax and the walk for the central square of any city: streets from
 *  Overture Maps (OpenStreetMap), measured off the main thread. */
import type { CityConfig } from '../config/cities'
import { persistentCachedFetch } from '../lib/persistent-cache'
import { RADIUS_M, type CitySyntax, type measureSyntax } from '../lib/space-syntax'
import { FORM_WINDOW_M, TILE_ZOOM, queue } from './city-form'
import { prepared } from './prepared'
import { readStreets, STARTS_WITHIN_M, WALK_SIDE_M, type CityWalk, type Link, type measureWalk } from './city-walk'

export type { CitySyntax }
/** A street at the edge has its neighbours too, or the edge would look quiet. */
const SIDE_M = FORM_WINDOW_M + 2 * RADIUS_M

/** Eight cities at once would be eight threads; a phone runs out of memory. */
const line = queue(2)

/** Seconds of work a city, off the main thread. */
const measure = <T>(worker: Worker, args: unknown[]) => new Promise<T>((resolve, reject) => {
  const end = (settle: () => void) => { clearTimeout(hung); worker.terminate(); settle() }
  const hung = setTimeout(() => end(() => reject(new Error('The streets took too long to measure'))), 120_000)
  worker.onmessage = ({ data }: MessageEvent<T>) => end(() => resolve(data))
  worker.onerror = (e) => end(() => reject(new Error(e.message || 'The streets could not be measured')))
  worker.postMessage(args)
})

export function fetchCitySyntax(city: Pick<CityConfig, 'center'>): Promise<CitySyntax> {
  const key = `form/syntax/v1/${city.center.join()}`
  return persistentCachedFetch(key, () => prepared(key, async () => {
    const { tiles, release } = await readStreets(city.center, SIDE_M, false)
    const args: Parameters<typeof measureSyntax> = [tiles, city.center, SIDE_M, TILE_ZOOM, release]
    return line(() => measure<CitySyntax>(new Worker(new URL('../lib/space-syntax.worker.ts', import.meta.url), { type: 'module' }), args))
  }), 86_400_000)
}

/** The streets of the last city asked about: every new link asks for the same ones. */
let lastStreets: { key: string; read: ReturnType<typeof readStreets> } | undefined

/** The same walks with streets that are not there. Kept nowhere: it is somebody's idea. */
export async function fetchWhatIf(city: Pick<CityConfig, 'center'>, links: Link[]): Promise<CityWalk> {
  const key = city.center.join()
  if (lastStreets?.key !== key) {
    const read = readStreets(city.center, WALK_SIDE_M)
    lastStreets = { key, read }
    read.catch(() => { if (lastStreets?.read === read) lastStreets = undefined })
  }
  const { tiles, release } = await lastStreets!.read
  const args: Parameters<typeof measureWalk> = [tiles, city.center, release, STARTS_WITHIN_M, links]
  return line(() => measure<CityWalk>(new Worker(new URL('../lib/city-walk.worker.ts', import.meta.url), { type: 'module' }), args))
}

export function fetchCityWalk(city: Pick<CityConfig, 'center'>): Promise<CityWalk> {
  const key = `form/walk/v2/${city.center.join()}`
  return persistentCachedFetch(key, () => prepared(key, async () => {
    const { tiles, release } = await readStreets(city.center, WALK_SIDE_M)
    const args: Parameters<typeof measureWalk> = [tiles, city.center, release]
    return line(() => measure<CityWalk>(new Worker(new URL('../lib/city-walk.worker.ts', import.meta.url), { type: 'module' }), args))
  }), 86_400_000)
}
