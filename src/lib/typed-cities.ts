/** A typed city is not in the app's list, so a link has to carry it. */
import type { CityConfig } from '../config/cities'
import { candidateToCityConfig } from './city-facts'

export const packCity = (c: CityConfig) => [c.id, c.name, c.countryName ?? '', c.country, c.center[0], c.center[1], c.zoom, c.timezone].join('~')

/** Anyone can write a link, so every field is checked. */
export function unpackCity(packed: string): CityConfig | null {
  const [id, name, countryName, countryCode, lng, lat, zoom, timezone] = packed.split('~')
  const center: [number, number] = [Number(lng), Number(lat)]
  if (!/^[\p{L}\p{N}.-]{1,120}$/u.test(id) || !name || name.length > 80 || !(Math.abs(center[0]) <= 180 && Math.abs(center[1]) <= 85) || !(Number(zoom) >= 3 && Number(zoom) <= 18)) return null
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }) } catch { return null }
  return candidateToCityConfig({ id, name, admin: null, country: countryName.slice(0, 80), countryCode: countryCode.slice(0, 2), center, zoom: Number(zoom), timezone, population: null, elevationM: null, sources: ['open-meteo'] } as never)
}
