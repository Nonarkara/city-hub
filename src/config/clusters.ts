/** Dwelling clusters: one way of building homes, seen in a 500 m square. Each square
 *  is centred on a named OpenStreetMap object (src/data/clusters.json), never on a
 *  point somebody guessed. They stay out of CITIES: nothing here is a city, so
 *  its 500 m square is never ranked among cities. */
import CLUSTER_PLACES from '../data/clusters.json' with { type: 'json' }
import CLIENT_PLACES from '../data/client-cities.json' with { type: 'json' }
import { candidateToCityConfig } from '../lib/city-facts'
import { CITIES, type CityConfig } from './cities'

export const CLUSTER_SIDE_M = 500

const config = (c: (typeof CLUSTER_PLACES)[number], zoom: number): CityConfig => ({
  ...candidateToCityConfig({ id: c.id, name: c.name, admin: null, country: c.country, countryCode: c.code, center: [c.lng, c.lat], zoom, timezone: c.timezone, population: null, elevationM: null, sources: ['open-meteo'] } as never),
  hudClockLabel: c.label,
})

export const CLUSTERS: CityConfig[] = CLUSTER_PLACES.map((c) => ({
  ...config(c, 16),
  side: CLUSTER_SIDE_M,
  place: c.place,
  distinctiveness: `A 500 m square of homes around ${c.place}. City-wide figures are not attached to it.`,
}))
export const isCluster = (id: string) => CLUSTERS.some((c) => c.id === id)
/** Clusters whose history Dr Non has approved. Each is a page of its own at /<id> (<id>.html, listed in vite.config.ts). */
export const HISTORIES = ['shanghai-lilong']
/** Every place a reader can open by its id. */
export const PLACES: CityConfig[] = [...CITIES, ...CLUSTERS]
/** Cities shown in our other sites' frames (/embed), each on a named OpenStreetMap
 *  object. Prepared like the rest, but on no menu and in no ranking here. */
export const CLIENT_CITIES: CityConfig[] = CLIENT_PLACES.map((c) => config(c, 14))
/** Every place this site holds prepared maps for. */
export const PREPARED: CityConfig[] = [...PLACES, ...CLIENT_CITIES]
