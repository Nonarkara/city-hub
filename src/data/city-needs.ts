/**
 * Daily needs within a walk of the centre.
 *
 * Categories already used for OpenStreetMap places in this product, read for
 * any city from the same OpenFreeMap tiles as the transit stops. A category
 * with no feature in the square is "none mapped": never 0 m and never 0 min.
 *
 * Walking minutes follow the street network from city-walk.ts, at 4.8 km/h.
 */
import type { CityConfig } from '../config/cities'
import { cachedFetch } from '../lib/cached-fetch'
import { fetchCityStops, minutesTo, type CityWalk } from './city-walk'
import { FORM_WINDOW_M, readStreetMap, squareAround, TILE_ZOOM } from './city-form'

const DAY = 86_400_000

export const NEED_IDS = ['shop', 'school', 'clinic', 'hospital', 'park', 'stop'] as const
export type NeedId = (typeof NEED_IDS)[number]

export const NEED_LABEL: Record<NeedId, string> = {
  shop: 'Shop or market',
  school: 'School',
  clinic: 'Clinic or pharmacy',
  hospital: 'Hospital',
  park: 'Park',
  stop: 'Transit stop',
}

export interface NeedPlace {
  id: NeedId
  lng: number
  lat: number
  name: string | null
}

export interface NeedReading {
  id: NeedId
  /** Features of this category mapped in the square. 0 means none mapped. */
  mapped: number
  /** Street-network minutes to the nearest mapped feature. Null when none mapped, or none reached in 12 min. */
  minutes: number | null
  name: string | null
}

export interface CityNeeds {
  places: NeedPlace[]
  readings: NeedReading[]
  source: string
}

const SHOP = /^(marketplace|supermarket|convenience|mall|department_store|greengrocer|bakery|butcher|clothes|kiosk|general|grocery|shop)$/
const SCHOOL = /^(school|college|university|kindergarten)$/
const CLINIC = /^(clinic|doctors|pharmacy|dentist)$/
const HOSPITAL = /^hospital$/
const PARK = /^(park|garden|playground)$/
const STOP = /^(bus_stop|bus_station|tram_stop|station|halt|subway|ferry_terminal)$/

export function needOf(kind: string, cls = ''): NeedId | null {
  const k = kind || cls
  if (HOSPITAL.test(k) || HOSPITAL.test(cls)) return 'hospital'
  if (CLINIC.test(k) || CLINIC.test(cls)) return 'clinic'
  if (SCHOOL.test(k) || SCHOOL.test(cls)) return 'school'
  if (SHOP.test(k) || SHOP.test(cls) || cls === 'shop' || cls === 'grocery') return 'shop'
  if (PARK.test(k) || PARK.test(cls) || cls === 'park') return 'park'
  if (STOP.test(k)) return 'stop'
  return null
}

const inSquare = (lng: number, lat: number, win: ReturnType<typeof squareAround>) =>
  lng >= win.west && lng <= win.east && lat >= win.south && lat <= win.north

/** A point that was mapped: the feature's own point, or the first vertex of a park. Never an invented centre. */
function pointOf(g: GeoJSON.Geometry): [number, number] | null {
  if (g.type === 'Point') return g.coordinates as [number, number]
  if (g.type === 'MultiPoint' && g.coordinates[0]) return g.coordinates[0] as [number, number]
  if (g.type === 'Polygon' && g.coordinates[0]?.[0]) return g.coordinates[0][0] as [number, number]
  if (g.type === 'MultiPolygon' && g.coordinates[0]?.[0]?.[0]) return g.coordinates[0][0][0] as [number, number]
  return null
}

export function readNeedPlaces(layers: Record<string, { length: number; feature: (i: number) => { properties: Record<string, unknown>; toGeoJSON: (x: number, y: number, z: number) => GeoJSON.Feature } }>, x: number, y: number, win: ReturnType<typeof squareAround>): NeedPlace[] {
  const out: NeedPlace[] = []
  const take = (layer: string, parkLayer: boolean) => {
    const src = layers[layer]
    if (!src) return
    for (let i = 0; i < src.length; i++) {
      const f = src.feature(i)
      const p = f.properties
      const kind = String(p.subclass ?? p.class ?? p.amenity ?? '')
      const cls = String(p.class ?? '')
      const id = parkLayer ? 'park' : needOf(kind, cls)
      if (!id || id === 'stop') continue
      const g = f.toGeoJSON(x, y, TILE_ZOOM)
      const at = pointOf(g.geometry)
      if (!at || !inSquare(at[0], at[1], win)) continue
      const name = typeof p.name === 'string' ? p.name : typeof p['name:en'] === 'string' ? p['name:en'] : null
      out.push({ id, lng: at[0], lat: at[1], name })
    }
  }
  take('poi', false)
  take('park', true)
  return out
}

export function measureNeeds(places: NeedPlace[], walk: CityWalk | null): NeedReading[] {
  return NEED_IDS.map((id) => {
    const of = places.filter((p) => p.id === id)
    if (!of.length) return { id, mapped: 0, minutes: null, name: null }
    if (!walk) return { id, mapped: of.length, minutes: null, name: of[0].name }
    let best: { minutes: number; name: string | null } | null = null
    for (const p of of) {
      const minutes = minutesTo(walk, p.lng, p.lat)
      if (minutes === null) continue
      if (!best || minutes < best.minutes) best = { minutes, name: p.name }
    }
    return { id, mapped: of.length, minutes: best ? best.minutes : null, name: best?.name ?? of[0].name }
  })
}

export function reachedWithin(readings: NeedReading[], minutes: number): { n: number; k: number } {
  const known = readings.filter((r) => r.mapped > 0)
  return { n: known.filter((r) => r.minutes !== null && r.minutes <= minutes).length, k: NEED_IDS.length }
}

export function fetchCityNeeds(city: Pick<CityConfig, 'center'>, walk: CityWalk | null): Promise<CityNeeds> {
  return cachedFetch(`form/needs/v1/${city.center.join()}`, async () => {
    const win = squareAround(city.center, FORM_WINDOW_M)
    const found = (await readStreetMap(city.center, (layers, x, y) => readNeedPlaces(layers as never, x, y, win))).flat()
    const stops = await fetchCityStops(city)
    const stopPlaces: NeedPlace[] = stops.points.features.flatMap((f) => {
      if (f.geometry.type !== 'Point') return []
      const [lng, lat] = f.geometry.coordinates
      return [{ id: 'stop' as const, lng, lat, name: typeof f.properties?.name === 'string' ? f.properties.name : null }]
    })
    const places = [...found, ...stopPlaces]
    return { places, readings: measureNeeds(places, walk), source: 'OpenStreetMap · OpenFreeMap' }
  }, DAY).then((needs) => ({ ...needs, readings: measureNeeds(needs.places, walk) }))
}
