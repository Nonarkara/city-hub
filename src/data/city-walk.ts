/**
 * How far a person really gets on foot from the middle of a city.
 *
 * The streets are Overture Maps' own network (OpenStreetMap), joined where it
 * says they join, so a bridge over a road is not a crossing. Everyone walks at
 * the same speed from every centre: what differs is the city.
 *
 * Conservation law: a walk is never shorter than the straight line. So the
 * ground reached in T minutes is at most the circle a person would reach with
 * nothing in the way, and the share of that circle is between 0 and 100%.
 *
 * What it leaves out: hills, waiting to cross, and paths nobody has mapped.
 */
import type { CityConfig } from '../config/cities'
import { cachedFetch } from '../lib/cached-fetch'
import { persistentCachedFetch } from '../lib/persistent-cache'
import { along, between, streetGraph, type Point, type RawStreet, type RawStreets } from '../lib/street-graph'
import { FORM_WINDOW_M, readOverture, readStreetMap, squareAround, TILE_ZOOM } from './city-form'

/** 4.8 km/h, a common planning figure for walking. */
export const WALK_M_PER_MIN = 80
/** At this speed the circle still fits in the measured square. 15 min is 1,200 m;
 *  the square only holds 1,000 m from the centre to the edge. */
export const MAX_MINUTES = 12
/** Straight-line metres a 15-minute walk would need. */
export const FIFTEEN_MIN_M = 15 * WALK_M_PER_MIN
/** From the street to a door or a bench: as far as ground counts as reached. */
const OFF_STREET_M = 50
/** Posts closer than this are one place to board: a bus station is not twenty stops. */
const ONE_STOP_M = 60
/** How far a walk is followed for the detour, well past the last minute shown. */
const FARTHEST_M = 4000
const CELL_M = 10
const PIECE_M = 15
const DAY = 86_400_000

export interface CityWalk {
  /** Streets grouped by the minute they are reached; `t` is missing where they are not. */
  streets: GeoJSON.FeatureCollection
  rails: GeoJSON.FeatureCollection
  start: [number, number]
  /** Share of the straight-line circle reached, by minute; index 0 is unused. */
  reach: number[]
  /** Metres walked per metre of straight line, for the middle one of all streets
   *  300 to 960 m out, in time or not: a long way round must not leave itself out. */
  detour: number | null
  release: string
}

const parse = (v: unknown): Array<Record<string, unknown>> => { try { return JSON.parse(String(v)) as [] } catch { return [] } }

/** Whether anyone may walk here. Rules apply in order, so a later one wins. */
export function walkable(p: Record<string, unknown>): boolean {
  if (p.subtype !== 'road' || p.class === 'motorway') return false
  let open = true
  for (const rule of parse(p.access_restrictions ?? '[]')) {
    const when = (rule.when ?? {}) as { mode?: string[] }
    // One-way for cars, or a height limit, says nothing about walking.
    if (when.mode ? !when.mode.includes('foot') : Object.keys(when).length > 0) continue
    open = rule.access_type !== 'denied'
  }
  return open
}

export function measureWalk(tiles: RawStreets[], centre: [number, number], release: string): CityWalk {
  const half = FORM_WINDOW_M / 2
  const inside = (p: Point) => Math.abs(p.x) <= half && Math.abs(p.y) <= half
  const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
  const { at, links, edges, rails, degrees } = streetGraph(tiles, centre, FORM_WINDOW_M, TILE_ZOOM)

  // Start on the main network: the nearest corner may be a courtyard that
  // joins nothing.
  const group = new Int32Array(at.length).fill(-1)
  const size: number[] = []
  at.forEach((_, first) => {
    if (group[first] >= 0) return
    const id = size.push(0) - 1, queue = [first]
    group[first] = id
    for (let k = 0; k < queue.length; k++) { size[id]++; for (const { to } of links[queue[k]]) if (group[to] < 0) { group[to] = id; queue.push(to) } }
  })
  const main = size.indexOf(size.reduce((a, b) => Math.max(a, b), 0))
  let start = -1
  at.forEach((p, i) => { if (group[i] === main && (start < 0 || Math.hypot(p.x, p.y) < Math.hypot(at[start].x, at[start].y))) start = i })
  if (start < 0 || Math.hypot(at[start].x, at[start].y) > 200) throw new Error('No streets at the centre')

  // Shortest walk to every corner. One bucket per metre; a corner found again
  // by a shorter way goes back in, so the answer is exact.
  const walked = new Float64Array(at.length).fill(Infinity)
  const farthest = MAX_MINUTES * WALK_M_PER_MIN
  const buckets: number[][] = Array.from({ length: FARTHEST_M + 1 }, () => [])
  walked[start] = 0
  buckets[0].push(start)
  for (const bucket of buckets) for (let k = 0; k < bucket.length; k++) {
    for (const { to, m } of links[bucket[k]]) {
      const d = walked[bucket[k]] + m
      if (d < walked[to] && d <= FARTHEST_M) { walked[to] = d; buckets[Math.floor(d)].push(to) }
    }
  }

  const from = at[start]
  const across = FORM_WINDOW_M / CELL_M
  const arrival = new Float64Array(across * across).fill(Infinity)
  const byTime = new Map<number, GeoJSON.Position[][]>()
  const ratios: number[] = []
  for (const { a, b, m, line } of edges) {
    const count = Math.max(1, Math.ceil(m / PIECE_M))
    for (let i = 0; i < count; i++) {
      const d = ((i + 0.5) / count) * m
      const piece = between(line, (i / count) * m, ((i + 1) / count) * m)
      const mid = along(line, null, d).p
      if (!inside(mid)) continue
      const far = Math.min(walked[a] + d, walked[b] + m - d)
      const t = far <= farthest ? Math.ceil((far / WALK_M_PER_MIN) * 4) / 4 : -1
      const same = byTime.get(t)
      if (same) same.push(piece.map(degrees)); else byTime.set(t, [piece.map(degrees)])
      const straight = gap(mid, from)
      if (straight >= 300 && straight <= farthest) ratios.push(far / straight)
      if (t < 0) continue
      const reach = OFF_STREET_M / CELL_M
      const col = Math.floor((mid.x + half) / CELL_M), row = Math.floor((mid.y + half) / CELL_M)
      for (let y = Math.max(0, row - reach); y <= Math.min(across - 1, row + reach); y++) for (let x = Math.max(0, col - reach); x <= Math.min(across - 1, col + reach); x++) {
        const off = Math.hypot((x + 0.5) * CELL_M - half - mid.x, (y + 0.5) * CELL_M - half - mid.y)
        if (off <= OFF_STREET_M && far + off < arrival[y * across + x]) arrival[y * across + x] = far + off
      }
    }
  }
  const reach = Array.from({ length: MAX_MINUTES + 1 }, (_, t) => {
    let ground = 0, got = 0
    for (let y = 0; y < across; y++) for (let x = 0; x < across; x++) {
      if (Math.hypot((x + 0.5) * CELL_M - half - from.x, (y + 0.5) * CELL_M - half - from.y) > t * WALK_M_PER_MIN) continue
      ground++
      if (arrival[y * across + x] <= t * WALK_M_PER_MIN) got++
    }
    return ground ? (got / ground) * 100 : 0
  })
  ratios.sort((a, b) => a - b)
  const middle = ratios[Math.floor(ratios.length / 2)]
  const collect = (lines: GeoJSON.Position[][], properties: object): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates: lines } })
  return {
    streets: { type: 'FeatureCollection', features: [...byTime].map(([t, lines]) => collect(lines, t < 0 ? {} : { t })) },
    rails: { type: 'FeatureCollection', features: rails.length ? [collect(rails, {})] : [] },
    start: degrees(from), reach, detour: Number.isFinite(middle) ? middle : null, release,
  }
}

/** Every street a person may walk on, from the tiles around a centre. `drawnTwice`
 *  leaves out what is a second line beside a street already there. */
export function readStreets(center: [number, number], side = FORM_WINDOW_M, drawnTwice = true) {
  return readOverture('transportation', center, (layers, x, y): RawStreets => {
    const joints = new Map<string, Point>(), streets: RawStreet[] = []
    for (let i = 0; i < (layers.connector?.length ?? 0); i++) {
      const f = layers.connector.feature(i)
      joints.set(String(f.properties.id), f.loadGeometry()[0][0])
    }
    for (let i = 0; i < (layers.segment?.length ?? 0); i++) {
      const f = layers.segment.feature(i), p = f.properties
      const rail = p.subtype === 'rail'
      if (!rail && !walkable(p)) continue
      if (!drawnTwice && /^(sidewalk|crosswalk|cycle_crossing|driveway|parking_aisle)$/.test(String(p.subclass))) continue
      for (const line of f.loadGeometry()) streets.push({ id: String(p.id), line, rail, joints: parse(p.connectors ?? '[]').map((c) => String(c.connector_id)) })
    }
    return { x, y, extent: layers.segment?.extent ?? 4096, streets, joints }
  }, side)
}

export function fetchCityWalk(city: Pick<CityConfig, 'center'>): Promise<CityWalk> {
  return persistentCachedFetch(`form/walk/v1/${city.center.join()}`, async () => {
    const { tiles, release } = await readStreets(city.center)
    return measureWalk(tiles, city.center, release)
  }, DAY)
}

/** One point per place to board, the same distance rule in every city. The point
 *  kept is one that was mapped, never an average of several. */
export function boardingPlaces(points: GeoJSON.Feature<GeoJSON.Point>[]): GeoJSON.Feature<GeoJSON.Point>[] {
  const kept: GeoJSON.Feature<GeoJSON.Point>[] = []
  for (const f of [...points].sort((a, b) => Number(b.properties?.big) - Number(a.properties?.big))) {
    const [lng, lat] = f.geometry.coordinates, wide = Math.cos((lat * Math.PI) / 180)
    if (!kept.some(({ geometry: { coordinates: [x, y] } }) => Math.hypot((x - lng) * wide, y - lat) * 111_320 < ONE_STOP_M)) kept.push(f)
  }
  return kept
}

/** Street-network minutes from the walk start to a mapped point, plus the walk
 *  off the street. Null when no reached street is near enough to time it. */
export function minutesTo(walk: CityWalk, lng: number, lat: number): number | null {
  const wide = Math.cos((lat * Math.PI) / 180)
  const gap = (a: number, b: number, c: number, d: number) => Math.hypot((a - c) * wide, (b - d)) * 111_320
  const toSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const dx = (bx - ax) * wide, dy = by - ay
    const span = dx * dx + dy * dy
    const f = span === 0 ? 0 : Math.max(0, Math.min(1, (((px - ax) * wide) * dx + (py - ay) * dy) / span))
    return gap(px, py, ax + f * (bx - ax), ay + f * (by - ay))
  }
  let best: number | null = null
  for (const f of walk.streets.features) {
    const t = f.properties?.t
    if (typeof t !== 'number' || f.geometry.type !== 'MultiLineString') continue
    for (const line of f.geometry.coordinates) {
      for (let i = 1; i < line.length; i++) {
        const off = toSegment(lng, lat, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1])
        const minutes = t + off / WALK_M_PER_MIN
        if (best === null || minutes < best) best = minutes
      }
    }
  }
  return best
}

export interface CityStops { points: GeoJSON.FeatureCollection; count: number }

/** Stops and stations volunteers have mapped, from OpenFreeMap's copy of
 *  OpenStreetMap. None may mean none, or that nobody has drawn them. */
export function fetchCityStops(city: Pick<CityConfig, 'center'>): Promise<CityStops> {
  return cachedFetch(`form/stops/${city.center.join()}`, async () => {
    const win = squareAround(city.center, FORM_WINDOW_M)
    const found = (await readStreetMap(city.center, (layers, x, y) => {
      const out: GeoJSON.Feature<GeoJSON.Point>[] = []
      for (let i = 0; i < (layers.poi?.length ?? 0); i++) {
        const f = layers.poi.feature(i), kind = String(f.properties.subclass)
        if (!/^(bus_stop|bus_station|tram_stop|station|halt|subway|ferry_terminal)$/.test(kind)) continue
        const g = f.toGeoJSON(x, y, TILE_ZOOM) as GeoJSON.Feature<GeoJSON.Point>
        const [lng, lat] = g.geometry.coordinates
        if (lng < win.west || lng > win.east || lat < win.south || lat > win.north) continue
        out.push({ ...g, properties: { big: /station|halt|subway|ferry/.test(kind), name: f.properties.name } })
      }
      return out
    })).flat()
    const once = boardingPlaces(found)
    return { points: { type: 'FeatureCollection', features: once }, count: once.length }
  }, DAY)
}
