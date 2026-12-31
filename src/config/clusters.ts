/** Dwelling clusters: one way of building homes, seen in a 500 m square. Each square
 *  is centred on a named OpenStreetMap object (src/data/clusters.json), never on a
 *  point somebody guessed. They stay out of CITIES: nothing here is a city, so
 *  its 500 m square is never ranked among cities. */
import CLUSTER_PLACES from '../data/clusters.json' with { type: 'json' }
import { candidateToCityConfig } from '../lib/city-facts'
import { CITIES, type CityConfig } from './cities'

export const CLUSTER_SIDE_M = 500

export const CLUSTERS: CityConfig[] = CLUSTER_PLACES.map((c) => ({
  ...candidateToCityConfig({ id: c.id, name: c.name, admin: null, country: c.country, countryCode: c.code, center: [c.lng, c.lat], zoom: 16, timezone: c.timezone, population: null, elevationM: null, sources: ['open-meteo'] } as never),
  hudClockLabel: c.label,
  side: CLUSTER_SIDE_M,
  place: c.place,
  distinctiveness: `A 500 m square of homes around ${c.place}. City-wide figures are not attached to it.`,
}))
export const isCluster = (id: string) => CLUSTERS.some((c) => c.id === id)
/** Every place this site holds prepared maps for. */
export const PLACES: CityConfig[] = [...CITIES, ...CLUSTERS]
