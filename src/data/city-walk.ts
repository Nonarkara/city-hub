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
import { timeoutSignal } from '../lib/request-timeout'
import { FORM_WINDOW_M, readOverture, readSquare, squareAround, TILE_ZOOM } from './city-form'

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
const CELL_M = 10
const PIECE_M = 15
const DAY = 86_400_000

type Point = { x: number; y: number }

/** One street, or the part of one that a tile holds. Coordinates in tile units. */
export interface RawStreet { id: string; line: Point[]; joints: string[]; rail: boolean }
export interface RawStreets { x: number; y: number; extent: number; streets: RawStreet[]; joints: Map<string, Point> }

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
  const n = 2 ** TILE_ZOOM
  const tileM = (40_075_016.686 * Math.cos((centre[1] * Math.PI) / 180)) / n
  const cx = ((centre[0] + 180) / 360) * n
  const cy = ((1 - Math.asinh(Math.tan((centre[1] * Math.PI) / 180)) / Math.PI) / 2) * n
  const half = FORM_WINDOW_M / 2
  // Metres east and south of the centre from here on.
  const degrees = (p: Point): [number, number] => [((cx + p.x / tileM) / n) * 360 - 180,
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (cy + p.y / tileM)) / n))) * 180) / Math.PI]
  const inside = (p: Point) => Math.abs(p.x) <= half && Math.abs(p.y) <= half

  const at: Point[] = []
  const links: Array<Array<{ to: number; m: number }>> = []
  const node = (p: Point) => { links.push([]); return at.push(p) - 1 }
  const byJoint = new Map<string, number>()
  const cuts = new Map<string, number[]>()
  const edges: Array<{ a: number; b: number; line: Point[]; m: number }> = []
  const rails: GeoJSON.Position[][] = []
  const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

  for (const tile of tiles) {
    const e = tile.extent
    const metres = (p: Point): Point => ({ x: (tile.x + p.x / e - cx) * tileM, y: (tile.y + p.y / e - cy) * tileM })
    for (const street of tile.streets) {
      for (const line of cutLine(street.line, e)) {
        const m = line.map(metres)
        if (street.rail) {
          for (const part of cutLine(m.map((p) => ({ x: p.x + half, y: p.y + half })), FORM_WINDOW_M)) rails.push(part.map((p) => degrees({ x: p.x - half, y: p.y - half })))
          continue
        }
        // Where along this line each joint sits: the tile may have dropped the
        // point itself from a straight stretch, but not moved the line.
        const stops: Array<{ d: number; node: number; p: Point }> = []
        const joint = (d: number, p: Point, key: string) => {
          let id = byJoint.get(key)
          if (id === undefined) byJoint.set(key, id = node(p))
          stops.push({ d, node: id, p })
        }
        for (const key of street.joints) {
          const p = tile.joints.get(key)
          if (!p || p.x < 0 || p.y < 0 || p.x > e || p.y > e) continue
          const here = along(m, metres(p))
          if (here.off < 3) joint(here.d, here.p, key)
        }
        // Where the tile edge cuts a street, its two halves are sewn together.
        for (const [end, d] of [[0, 0], [line.length - 1, length(m)]] as const) {
          const q = line[end]
          // Not `=== 0`: a cut end can land a hair off the edge.
          if (q.x > 1e-6 && q.y > 1e-6 && q.x < e - 1e-6 && q.y < e - 1e-6) continue
          const known = cuts.get(street.id) ?? []
          let id = known.find((k) => gap(at[k], m[end]) < 3)
          if (id === undefined) { id = node(m[end]); cuts.set(street.id, [...known, id]) }
          stops.push({ d, node: id, p: m[end] })
        }
        stops.sort((a, b) => a.d - b.d)
        // A dead end without a joint of its own is still a place to walk to.
        if (!stops.length || stops[0].d > 1) stops.unshift({ d: 0, node: node(m[0]), p: m[0] })
        const total = length(m)
        if (total - stops[stops.length - 1].d > 1) stops.push({ d: total, node: node(m[m.length - 1]), p: m[m.length - 1] })
        for (let i = 1; i < stops.length; i++) {
          const a = stops[i - 1], b = stops[i], far = b.d - a.d
          if (far <= 0) continue
          links[a.node].push({ to: b.node, m: far })
          links[b.node].push({ to: a.node, m: far })
          edges.push({ a: a.node, b: b.node, m: far, line: between(m, a.d, b.d) })
        }
      }
    }
  }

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

const length = (line: Point[]) => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0), 0)

/** The point on a line nearest to `p`, or the one `d` metres along it. */
function along(line: Point[], p: Point | null, d = 0): { d: number; off: number; p: Point } {
  let best = { d: 0, off: Infinity, p: line[0] }, gone = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], m = Math.hypot(b.x - a.x, b.y - a.y)
    const f = m === 0 ? 0 : Math.max(0, Math.min(1, p ? ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (m * m) : (d - gone) / m))
    const q = { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) }
    const off = p ? Math.hypot(q.x - p.x, q.y - p.y) : Math.abs(gone + f * m - d)
    if (off < best.off) best = { d: gone + f * m, off, p: q }
    gone += m
  }
  return best
}

/** The stretch of a line from `d0` to `d1` metres. */
function between(line: Point[], d0: number, d1: number): Point[] {
  const out = [along(line, null, d0).p]
  let gone = 0
  for (let i = 1; i < line.length; i++) {
    gone += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y)
    if (gone > d0 && gone < d1) out.push(line[i])
  }
  return [...out, along(line, null, d1).p]
}

/** Cut a line to its own tile; neighbours repeat a little of each other. */
export function cutLine(line: Point[], e: number): Point[][] {
  const out: Point[][] = []
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y
    let t0 = 0, t1 = 1
    for (const [p, q] of [[-dx, a.x], [dx, e - a.x], [-dy, a.y], [dy, e - a.y]]) {
      if (p === 0) { if (q < 0) t1 = -1 } else if (p < 0) t0 = Math.max(t0, q / p)
      else t1 = Math.min(t1, q / p)
    }
    if (t0 >= t1) continue
    const p = t0 === 0 ? a : { x: a.x + t0 * dx, y: a.y + t0 * dy }, q = t1 === 1 ? b : { x: a.x + t1 * dx, y: a.y + t1 * dy }
    if (t0 === 0 && out.length && out[out.length - 1][out[out.length - 1].length - 1] === a) out[out.length - 1].push(q)
    else out.push([p, q])
  }
  return out
}

export function fetchCityWalk(city: Pick<CityConfig, 'center'>): Promise<CityWalk> {
  return cachedFetch(`form/walk/${city.center.join()}`, async () => {
    const { tiles, release } = await readOverture('transportation', city.center, (layers, x, y): RawStreets => {
      const joints = new Map<string, Point>(), streets: RawStreet[] = []
      for (let i = 0; i < (layers.connector?.length ?? 0); i++) {
        const f = layers.connector.feature(i)
        joints.set(String(f.properties.id), f.loadGeometry()[0][0])
      }
      for (let i = 0; i < (layers.segment?.length ?? 0); i++) {
        const f = layers.segment.feature(i), p = f.properties
        const rail = p.subtype === 'rail'
        if (!rail && !walkable(p)) continue
        for (const line of f.loadGeometry()) streets.push({ id: String(p.id), line, rail, joints: parse(p.connectors ?? '[]').map((c) => String(c.connector_id)) })
      }
      return { x, y, extent: layers.segment?.extent ?? 4096, streets, joints }
    })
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
    const template = await cachedFetch('form/openfreemap', async () => {
      const res = await fetch('https://tiles.openfreemap.org/planet', { signal: timeoutSignal(15_000) })
      if (!res.ok) throw new Error(`OpenFreeMap ${res.status}`)
      return ((await res.json()) as { tiles: string[] }).tiles[0]
    }, DAY)
    const win = squareAround(city.center, FORM_WINDOW_M)
    const found = (await readSquare(city.center, async (x, y) => {
      const res = await fetch(template.replace('{z}', String(TILE_ZOOM)).replace('{x}', String(x)).replace('{y}', String(y)), { signal: timeoutSignal(30_000) })
      if (!res.ok) throw new Error(`OpenFreeMap ${res.status}`)
      return res.arrayBuffer()
    }, (layers, x, y) => {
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
