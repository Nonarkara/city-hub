/** A typed city is not in the app's list, so a link has to carry it. */
import { type CityConfig } from '../config/cities'
import { CLUSTER_SIDE_M, PLACES } from '../config/clusters'
import { candidateToCityConfig } from './city-facts'

export const packCity = (c: CityConfig) => [c.id, c.name, c.countryName ?? '', c.country, c.center[0], c.center[1], c.zoom, c.timezone, ...(c.side ? [c.side] : [])].join('~')

/** Anyone can write a link, so every field is checked. */
export function unpackCity(packed: string): CityConfig | null {
  const [id, name, countryName, countryCode, lng, lat, zoom, timezone, side] = packed.split('~')
  const center: [number, number] = [Number(lng), Number(lat)]
  if (!/^[\p{L}\p{N}.-]{1,120}$/u.test(id) || !name || name.length > 80 || !(Math.abs(center[0]) <= 180 && Math.abs(center[1]) <= 85) || !(Number(zoom) >= 3 && Number(zoom) <= 18)) return null
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }) } catch { return null }
  const city = candidateToCityConfig({ id, name, admin: null, country: countryName.slice(0, 80), countryCode: countryCode.slice(0, 2), center, zoom: Number(zoom), timezone, population: null, elevationM: null, sources: ['open-meteo'] } as never)
  if (Number(side) === CLUSTER_SIDE_M) city.side = CLUSTER_SIDE_M
  // A site is the reader's own pick, not a place a geocoder named.
  if (id.includes('.site.')) {
    city.gdeltQuery = `${name.replace(/ · site( \d+)?$/, '')} ${city.countryName}`.toLowerCase()
    // Charts know a city by its code: keep the root's, and say which site.
    const root = PLACES.find((c) => c.id === id.split('.site.')[0])?.hudClockLabel
    city.hudClockLabel = `${root ?? city.hudClockLabel}·${name.match(/ site (\d+)$/)?.[1] ?? 1}`
    city.distinctiveness = `A square you chose, centred on ${center[1].toFixed(4)}, ${center[0].toFixed(4)}. City-wide figures are not attached to it.`
  }
  return city
}

/** A chosen square answers to its city's live feeds. */
export const rootId = (id: string) => id.split('.site.')[0]
export const isSite = (c: { id: string; name: string }) => c.id.includes('.site.') || / · site( \d+)?$/.test(c.name)

/** The same city with its measured square moved to where the reader is looking. */
export function siteCity(from: CityConfig, center: [number, number], listed: CityConfig[]): CityConfig {
  const [root] = from.id.split('.site.'), name = from.name.replace(/ · site( \d+)?$/, '')
  const at = center.map((n) => n.toFixed(4))
  const id = `${root}.site.${at[1]}.${at[0]}`
  const nth = 1 + Math.max(0, ...listed.filter((c) => c.id.startsWith(`${root}.site.`) && c.id !== id).map((c) => Number(c.name.match(/ site (\d+)$/)?.[1] ?? 1)))
  return unpackCity(packCity({ ...from, id, name: `${name.slice(0, 64)} · site${nth > 1 ? ` ${nth}` : ''}`, center: [Number(at[0]), Number(at[1])] }))!
}
