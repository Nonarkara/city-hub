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
 * One doorstep is not a city: moving a single start 200 m changed the figure by
 * up to 23 points. So the walk is taken from every 100 m within 300 m of the
 * centre, and the figure is the middle one, with the range the middle half falls
 * in. Only the drawing starts at the centre itself.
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
/** At this speed the circle still fits in the measured square. */
export const MAX_MINUTES = 12
/** From the street to a door or a bench: as far as ground counts as reached. */
const OFF_STREET_M = 50
/** Posts closer than this are one place to board: a bus station is not twenty stops. */
const ONE_STOP_M = 60
/** How far a walk is followed for the detour, well past the last minute shown. */
const FARTHEST_M = 4000
const CELL_M = 20
const PIECE_M = 15
/** Starts: one every 100 m, no further than this from the centre. */
export const STARTS_WITHIN_M = 300
const START_EVERY_M = 100
/** Room for the farthest start's walk, and for a way round outside its circle.
 *  The same tiles space syntax reads, so nothing is fetched twice. */
export const WALK_SIDE_M = 3600
const DAY = 86_400_000

export interface CityWalk {
  /** Streets grouped by the minute they are reached; `t` is missing where they are not. */
  streets: GeoJSON.FeatureCollection
  rails: GeoJSON.FeatureCollection
  start: [number, number]
  /** Share of the straight-line circle reached, by minute, from the middle one of
   *  the starts; index 0 is unused. */
  reach: number[]
  /** The range the middle half of the starts falls in, by minute. */
  reachLow: number[]
  reachHigh: number[]
  /** Metres walked per metre of straight line, for the middle one of all streets
   *  300 to 960 m out, in time or not: a long way round must not leave itself out. */
  detour: number | null
  detourRange: [number, number] | null
  /** How many different corners were started from. */
  starts: number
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

/** The value a share `p` of the way up the sorted list. */
function quantile(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p, k = Math.floor(i)
  return sorted[k] + (sorted[Math.min(k + 1, sorted.length - 1)] - sorted[k]) * (i - k)
}

export function measureWalk(tiles: RawStreets[], centre: [number, number], release: string, startsWithin = STARTS_WITHIN_M): CityWalk {
  const half = FORM_WINDOW_M / 2
  const { at, links, edges, rails, degrees } = streetGraph(tiles, centre, FORM_WINDOW_M, TILE_ZOOM)

  // Start on the main network: the nearest corner may be a courtyard that
  // joins nothing. Main is what most of the square itself is on: across a river
  // with no way over on foot (Shanghai) there can be a larger one.
  const group = new Int32Array(at.length).fill(-1)
  const size: number[] = []
  at.forEach((_, first) => {
    if (group[first] >= 0) return
    const id = size.push(0) - 1, queue = [first]
    group[first] = id
    for (let k = 0; k < queue.length; k++) { if (Math.max(Math.abs(at[queue[k]].x), Math.abs(at[queue[k]].y)) <= half) size[id]++; for (const { to } of links[queue[k]]) if (group[to] < 0) { group[to] = id; queue.push(to) } }
  })
  const main = size.indexOf(size.reduce((a, b) => Math.max(a, b), 0))
  const near = at.flatMap((p, i) => (group[i] === main && Math.hypot(p.x, p.y) <= startsWithin + 200 ? [i] : []))
  /** The corner of the main network nearest to a point, if one is close enough. */
  const corner = (x: number, y: number, within: number) => {
    let best = -1, least = within
    for (const i of near) { const d = Math.hypot(at[i].x - x, at[i].y - y); if (d <= least) { least = d; best = i } }
    return best
  }
  const start = corner(0, 0, 200)
  if (start < 0) throw new Error('No streets at the centre')
  const starts = new Set([start])
  for (let y = -startsWithin; y <= startsWithin; y += START_EVERY_M) for (let x = -startsWithin; x <= startsWithin; x += START_EVERY_M) {
    const i = Math.hypot(x, y) <= startsWithin ? corner(x, y, START_EVERY_M) : -1
    if (i >= 0) starts.add(i) // none in a river, a palace or a park without paths
  }

  const farthest = MAX_MINUTES * WALK_M_PER_MIN
  /** Shortest walk to every corner. One bucket per metre; a corner found again
   *  by a shorter way goes back in, so the answer is exact. */
  const walkFrom = (first: number) => {
    const walked = new Float64Array(at.length).fill(Infinity)
    const buckets: number[][] = Array.from({ length: FARTHEST_M + 1 }, () => [])
    walked[first] = 0
    buckets[0].push(first)
    for (const bucket of buckets) for (let k = 0; k < bucket.length; k++) {
      for (const { to, m } of links[bucket[k]]) {
        const d = walked[bucket[k]] + m
        if (d < walked[to] && d <= FARTHEST_M) { walked[to] = d; buckets[Math.floor(d)].push(to) }
      }
    }
    return walked
  }

  // Every street in short pieces, once; each start reads the same ones.
  const pieces: Array<{ a: number; b: number; d: number; rest: number; mid: Point; line: Point[]; from: number; to: number }> = []
  const wide = startsWithin + START_EVERY_M + farthest
  for (const { a, b, m, line } of edges) {
    const count = Math.max(1, Math.ceil(m / PIECE_M))
    for (let i = 0; i < count; i++) {
      const d = ((i + 0.5) / count) * m, mid = along(line, null, d).p
      if (Math.abs(mid.x) <= wide && Math.abs(mid.y) <= wide) pieces.push({ a, b, d, rest: m - d, mid, line, from: (i / count) * m, to: ((i + 1) / count) * m })
    }
  }

  const across = 2 * Math.ceil((farthest + OFF_STREET_M) / CELL_M), edge = (across / 2) * CELL_M, off = Math.ceil(OFF_STREET_M / CELL_M)
  const measureFrom = (first: number) => {
    const walked = walkFrom(first), here = at[first]
    const arrival = new Float64Array(across * across).fill(Infinity)
    const ratios: number[] = []
    for (const { a, b, d, rest, mid } of pieces) {
      const far = Math.min(walked[a] + d, walked[b] + rest), dx = mid.x - here.x, dy = mid.y - here.y, straight = Math.hypot(dx, dy)
      if (straight >= 300 && straight <= farthest) ratios.push(far / straight)
      if (far > farthest) continue
      const col = Math.floor((dx + edge) / CELL_M), row = Math.floor((dy + edge) / CELL_M)
      for (let y = Math.max(0, row - off); y <= Math.min(across - 1, row + off); y++) for (let x = Math.max(0, col - off); x <= Math.min(across - 1, col + off); x++) {
        const step = Math.hypot((x + 0.5) * CELL_M - edge - dx, (y + 0.5) * CELL_M - edge - dy)
        if (step <= OFF_STREET_M && far + step < arrival[y * across + x]) arrival[y * across + x] = far + step
      }
    }
    const ground = new Array<number>(MAX_MINUTES + 1).fill(0), got = [...ground]
    for (let y = 0; y < across; y++) for (let x = 0; x < across; x++) {
      const straight = Math.hypot((x + 0.5) * CELL_M - edge, (y + 0.5) * CELL_M - edge)
      for (let t = Math.ceil(straight / WALK_M_PER_MIN); t <= MAX_MINUTES; t++) { ground[t]++; if (arrival[y * across + x] <= t * WALK_M_PER_MIN) got[t]++ }
    }
    ratios.sort((a, b) => a - b)
    return { reach: got.map((n, t) => (ground[t] ? (n / ground[t]) * 100 : 0)), detour: ratios[Math.floor(ratios.length / 2)] }
  }
  const all = [...starts].map(measureFrom)
  const sorted = (of: (one: typeof all[number]) => number) => all.map(of).sort((a, b) => a - b)
  const byMinute = Array.from({ length: MAX_MINUTES + 1 }, (_, t) => sorted((one) => one.reach[t]))
  // A street cut off from a start is Infinity: a start with no way round it is
  // still a start, so it stays in the list and only an endless middle is no answer.
  const detours = sorted((one) => one.detour ?? Infinity), middle = quantile(detours, 0.5)
  const known = Number.isFinite(middle) && Number.isFinite(quantile(detours, 0.75))

  // The drawing: the walk from the centre, inside the square.
  const walked = walkFrom(start)
  const byTime = new Map<number, GeoJSON.Position[][]>()
  for (const { a, b, d, rest, mid, line, from, to } of pieces) {
    if (Math.abs(mid.x) > half || Math.abs(mid.y) > half) continue
    const far = Math.min(walked[a] + d, walked[b] + rest)
    const t = far <= farthest ? Math.ceil((far / WALK_M_PER_MIN) * 4) / 4 : -1
    const piece = between(line, from, to).map(degrees), same = byTime.get(t)
    if (same) same.push(piece); else byTime.set(t, [piece])
  }
  const collect = (lines: GeoJSON.Position[][], properties: object): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates: lines } })
  return {
    streets: { type: 'FeatureCollection', features: [...byTime].map(([t, lines]) => collect(lines, t < 0 ? {} : { t })) },
    rails: { type: 'FeatureCollection', features: rails.length ? [collect(rails, {})] : [] },
    start: degrees(at[start]),
    reach: byMinute.map((v) => quantile(v, 0.5)), reachLow: byMinute.map((v) => quantile(v, 0.25)), reachHigh: byMinute.map((v) => quantile(v, 0.75)),
    detour: known ? middle : null, detourRange: known ? [quantile(detours, 0.25), quantile(detours, 0.75)] : null,
    starts: starts.size, release,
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
  return persistentCachedFetch(`form/walk/v2/${city.center.join()}`, async () => {
    const { tiles, release } = await readStreets(city.center, WALK_SIDE_M)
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
