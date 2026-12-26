/**
 * TMD Earthquake API — Thai Meteorological Department seismic events.
 * Real-time earthquake data for Thailand and surrounding region.
 *
 * Endpoint: https://data.tmd.go.th/api/DailySeismicEvent/v1/
 * - No API key required
 * - Returns: magnitude, depth, latitude, longitude, location, datetime
 *
 * Recent relevance: 2025 Myanmar earthquake was felt in Bangkok.
 * Early warning and seismic monitoring saves lives.
 */
import { cachedFetch } from '../lib/cached-fetch'
import { timeoutSignal } from '../lib/request-timeout'

const PROXY = import.meta.env?.VITE_PROXY_URL as string | undefined
const BASE = PROXY ? `${PROXY}/tmd-earthquake` : 'https://data.tmd.go.th/api/DailySeismicEvent/v1'

const TTL = 5 * 60 * 1000 // 5 min — earthquakes are rare but important

export interface EarthquakeEvent {
  id: string
  magnitude: number
  depthKm: number
  lat: number
  lng: number
  locationTH: string
  locationEN: string
  datetime: string
  nearBangkok: boolean
  distanceKmFromBkk: number
}

// Bangkok reference point
const BKK_LAT = 13.7563
const BKK_LNG = 100.5018

/** Haversine distance in km */
function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function magnitudeColor(mag: number): string {
  if (mag < 3) return '#8bc34a'
  if (mag < 4) return '#fdd835'
  if (mag < 5) return '#fb8c00'
  if (mag < 6) return '#e53935'
  return '#7e0023'
}

function magnitudeLabel(mag: number): string {
  if (mag < 3) return 'minor'
  if (mag < 4) return 'light'
  if (mag < 5) return 'moderate'
  if (mag < 6) return 'strong'
  if (mag < 7) return 'major'
  return 'great'
}

/** TMD's list runs from 1 January, so only the last week counts as news.
 *  "Near" is our distance rule; TMD does not say what was felt where. */
export function readTmd(data: unknown, now = Date.now()): EarthquakeEvent[] {
  const list = (data as { DailyEarthquakes?: Array<Record<string, string>> } | null)?.DailyEarthquakes
  // A reply without the list is a broken feed, not a quiet week.
  if (!Array.isArray(list)) throw new Error('TMD Earthquake: no list in the reply')
  return list.flatMap((e) => {
    const lat = Number(e.Latitude), lng = Number(e.Longitude), magnitude = Number(e.Magnitude)
    const at = Date.parse(`${String(e.DateTimeUTC).replace(' ', 'T')}Z`)
    if (!lat || !lng || !magnitude || !(now - at < 7 * 86_400_000)) return []
    const distance = distanceKm(BKK_LAT, BKK_LNG, lat, lng)
    return [{
      id: `${at}-${lat}-${lng}`,
      magnitude,
      depthKm: Number(e.Depth ?? 0),
      lat,
      lng,
      locationTH: String(e.OriginThai ?? ''),
      locationEN: /\(([^)]*)\)/.exec(e.OriginThai ?? '')?.[1] ?? '',
      datetime: new Date(at).toISOString(),
      nearBangkok: distance < 500 && magnitude >= 4,
      distanceKmFromBkk: Math.round(distance),
    }]
  }).sort((a, b) => b.datetime.localeCompare(a.datetime))
}

export async function fetchTmdEarthquakes(): Promise<EarthquakeEvent[]> {
  return cachedFetch('tmd/earthquakes', async () => {
    // TMD's published open-access parameters; without them the reply is empty.
    const res = await fetch(`${BASE}/?uid=api&ukey=api12345&format=json`, { signal: timeoutSignal(15_000) })
    if (!res.ok) throw new Error(`TMD Earthquake ${res.status}`)
    return readTmd(await res.json())
  }, TTL)
}

export async function fetchEarthquakeGeoJSON(): Promise<GeoJSON.FeatureCollection> {
  const events = await fetchTmdEarthquakes()
  return {
    type: 'FeatureCollection',
    features: events.map((e) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [e.lng, e.lat] as [number, number],
      },
      properties: {
        id: e.id,
        magnitude: e.magnitude,
        depthKm: e.depthKm,
        locationTH: e.locationTH,
        locationEN: e.locationEN,
        datetime: e.datetime,
        nearBangkok: e.nearBangkok,
        distanceKmFromBkk: e.distanceKmFromBkk,
        level: magnitudeLabel(e.magnitude),
        color: magnitudeColor(e.magnitude),
      },
    })),
  }
}
