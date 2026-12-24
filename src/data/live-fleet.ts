/**
 * What is moving in a city right now, where the city publishes it openly and
 * without a key. Every other city shows that there is no open feed: a dash,
 * not an empty street.
 *
 * Nothing here is estimated. A vehicle is drawn where it last reported itself,
 * and only while that report is less than five minutes old.
 */
import type { PbfReader } from 'pbf'
import { cachedFetch } from '../lib/cached-fetch'
import { timeoutSignal } from '../lib/request-timeout'

const PROXY = String(import.meta.env?.VITE_PROXY_URL ?? '').trim().replace(/\/$/, '')
const OLDEST_MS = 5 * 60_000

export interface Mover { id: string; lng: number; lat: number; /** When it was there, ms. */ at: number; /** Bikes standing at a dock. */ bikes?: number }
export interface Fleet { kind: 'transit' | 'bikes' | 'taxis'; movers: Mover[] }
type Reader = (res: Response) => Promise<Mover[]>

/** GTFS-realtime, the one format most transit agencies share. */
export async function readGtfsRealtime(bytes: Uint8Array): Promise<Mover[]> {
  const { PbfReader } = await import('pbf')
  const movers: Mover[] = []
  type Read<T> = (tag: number, into: T, pbf: PbfReader) => void
  const position: Read<Mover> = (tag, m, pbf) => { if (tag === 1) m.lat = pbf.readFloat(); else if (tag === 2) m.lng = pbf.readFloat() }
  const named: Read<Mover> = (tag, m, pbf) => { if (tag === 1) m.id = pbf.readString() }
  const vehicle: Read<Mover> = (tag, m, pbf) => {
    if (tag === 2) pbf.readMessage(position, m)
    else if (tag === 5) m.at = pbf.readVarint() * 1000
    else if (tag === 8) pbf.readMessage(named, m)
  }
  const entity: Read<Mover> = (tag, m, pbf) => { if (tag === 1) m.id = pbf.readString(); else if (tag === 4) pbf.readMessage(vehicle, m) }
  new PbfReader(bytes).readFields((tag: number, _: unknown, pbf: PbfReader) => {
    if (tag === 2) movers.push(pbf.readMessage(entity, { id: '', lng: NaN, lat: NaN, at: 0 }))
  }, null)
  return movers
}
const gtfs: Reader = async (res) => readGtfsRealtime(new Uint8Array(await res.arrayBuffer()))

/** Vilnius: a table with Lithuanian headings; time is seconds since local midnight. */
export function readVilnius(text: string, now = Date.now()): Mover[] {
  const [head, ...rows] = text.trim().split('\n').map((line) => line.split(','))
  const col = (name: string) => head.indexOf(name)
  const id = col('MasinosNumeris'), lng = col('Ilguma'), lat = col('Platuma'), time = col('MatavimoLaikas')
  if ([id, lng, lat, time].includes(-1)) throw new Error('Vilnius: headings changed')
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vilnius', timeStyle: 'medium' }).format(now).split(':').map(Number)
  const clock = h * 3600 + m * 60 + s
  // Just after midnight a report from just before it looks a day ahead.
  return rows.map((r) => ({ id: r[id], lng: Number(r[lng]) / 1e6, lat: Number(r[lat]) / 1e6, at: now - ((clock - Number(r[time]) + 86_400 + 60) % 86_400 - 60) * 1000 }))
}

/** Tallinn: kind, line, longitude, latitude, …, vehicle number. The lines carry
 *  no time, so each gets the time the city wrote the file. */
export const readTallinn = (text: string, written: number): Mover[] => text.trim().split('\n').map((line) => line.split(','))
  .map((r) => ({ id: `${r[0]}-${r[6]}`, lng: Number(r[2]) / 1e6, lat: Number(r[3]) / 1e6, at: written }))

interface TaxiFeed { features: Array<{ geometry: { coordinates: Array<[number, number]> }; properties: { timestamp: string } }> }
/** The feed lists places, not taxis: the tenth one now is not the tenth one a
 *  minute ago. So each reading gets names of its own, and no two are joined.
 *
 *  Several times a day most of the island drops out of it at once: 2,107 taxis
 *  at 12:44 and 154 at 12:49 on 24 December 2026, still marked "healthy". In five
 *  days of its archive the lowest whole reading was 1,589; broken ones ran up to
 *  1,494, and one to 1,663.
 *  ponytail: a floor, so a reading that lost half of a busy hour still passes.
 *  Compare with the last good reading if that proves to matter. */
const WHOLE_ISLAND = 1500
export function readTaxis({ features: [f] }: TaxiFeed): Mover[] {
  if (f.geometry.coordinates.length < WHOLE_ISLAND) throw new Error('Taxi feed is missing most of the island')
  return f.geometry.coordinates.map(([lng, lat], i) => ({ id: `${f.properties.timestamp} ${i}`, lng, lat, at: Date.parse(f.properties.timestamp) }))
}
const docks: Reader = async (res) => {
  const { network } = (await res.json()) as { network: { stations: Array<{ id: string; longitude: number; latitude: number; timestamp: string; free_bikes: number | null }> } }
  // A dock that does not say how many bikes it has is left out, not called empty.
  return network.stations.flatMap((s) => s.free_bikes === null ? [] : [{ id: s.id, lng: s.longitude, lat: s.latitude, at: Date.parse(s.timestamp.replace(/\+00:00Z$/, 'Z')), bikes: s.free_bikes }])
}
const bikes = (network: string, credit: string) => ({ kind: 'bikes' as const, url: `https://api.citybik.es/v2/networks/${network}`, read: docks, credit: `${credit}, CityBikes` })

export const FLEETS: Record<string, { kind: Fleet['kind']; url: string; read: Reader; credit: string }> = {
  prague: { kind: 'transit', url: 'https://api.golemio.cz/v2/vehiclepositions/gtfsrt/vehicle_positions.pb', read: gtfs, credit: 'PID, Golemio' },
  sofia: { kind: 'transit', url: 'https://gtfs.sofiatraffic.bg/api/v1/vehicle-positions', read: gtfs, credit: 'Sofia Traffic' },
  // These four send no permission for other websites to read them, so our proxy asks.
  bucharest: { kind: 'transit', url: `${PROXY}/fleet-bucharest`, read: gtfs, credit: 'TPBI' },
  warsaw: { kind: 'transit', url: `${PROXY}/fleet-warsaw`, read: gtfs, credit: 'ZTM, mkuran.pl' },
  tallinn: { kind: 'transit', url: `${PROXY}/fleet-tallinn`, read: async (res) => readTallinn(await res.text(), Date.parse(res.headers.get('last-modified') ?? '')), credit: 'Tallinn Transport' },
  vilnius: { kind: 'transit', url: `${PROXY}/fleet-vilnius`, read: async (res) => readVilnius(await res.text()), credit: 'stops.lt' },
  singapore: { kind: 'taxis', url: 'https://api.data.gov.sg/v1/transport/taxi-availability', read: async (res) => readTaxis((await res.json()) as TaxiFeed), credit: 'LTA, data.gov.sg' },
  barcelona: bikes('bicing', 'Bicing'),
  budapest: bikes('mol-bubi', 'MOL Bubi'),
  ljubljana: bikes('bicikelj', 'BicikeLJ'),
  brasilia: bikes('bikebrasilia', 'Bike Brasília'),
}

/** Only what reported itself in the last five minutes. If nothing did, the feed
 *  has stopped, and that is a failure, not a city standing still. */
export function fresh(movers: Mover[], now = Date.now()): Mover[] {
  const placed = movers.filter((m) => m.id && Number.isFinite(m.lng) && Number.isFinite(m.lat) && (m.lng !== 0 || m.lat !== 0))
  const recent = placed.filter((m) => now - m.at < OLDEST_MS)
  if (!recent.length) throw new Error('Feed has no recent report')
  return recent
}

export function fetchFleet(cityId: string): Promise<Fleet> {
  const { kind, url, read } = FLEETS[cityId]
  // Bikes are not on the move: their feed is asked once a minute.
  return cachedFetch(`fleet/${cityId}`, async () => {
    const res = await fetch(url, { signal: timeoutSignal(12_000), cache: 'no-store' })
    if (!res.ok) throw new Error(`${cityId} live feed ${res.status}`)
    return { kind, movers: fresh(await read(res)) }
  }, kind === 'bikes' ? 60_000 : 10_000, 60_000)
}

// ── Speed ───────────────────────────────────────────────────────────────────

export type Track = Mover[]
const metres = (a: Mover, b: Mover) => Math.hypot((a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111_320)

/** Add a reading to what is known. Keeps the last few minutes of each vehicle
 *  and forgets those that have left the feed. */
export function follow(tracks: Map<string, Track>, movers: Mover[]): Map<string, Track> {
  return new Map(movers.map((m) => {
    const past = tracks.get(m.id) ?? [], last = past[past.length - 1]
    if (!last) return [m.id, [m]]
    if (m.at <= last.at) return [m.id, past]
    // Faster than 100 km/h through a city centre is a bad fix or a reused number.
    if (metres(last, m) / ((m.at - last.at) / 1000) > 28) return [m.id, [m]]
    return [m.id, [...past, m].filter((f) => m.at - f.at <= OLDEST_MS)]
  }))
}

/** Speed as a passenger feels it, stops and red lights included, in km/h: all
 *  the ground covered over all the time taken. Only vehicles followed for a full
 *  minute count: in a shorter look, a tram at a red light passes for a parked one
 *  and the rest look fast. Null until five of them have moved. */
export function pace(tracks: Iterable<Track>): number | null {
  let ground = 0, seconds = 0, moving = 0
  for (const track of tracks) {
    const far = track.reduce((sum, f, i) => (i ? sum + metres(track[i - 1], f) : 0), 0)
    const time = (track[track.length - 1].at - track[0].at) / 1000
    if (time < 60 || far < 30) continue
    moving++
    ground += far
    seconds += time
  }
  return moving >= 5 ? (ground / seconds) * 3.6 : null
}
