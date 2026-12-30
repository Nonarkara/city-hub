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
const CELL_M = 20
const PIECE_M = 15
/** Starts: one every 100 m, no further than this from the centre. */
export const STARTS_WITHIN_M = 300
const START_EVERY_M = 100
/** Room for the farthest start's walk, and for a way round outside its circle.
 *  The same tiles space syntax reads, so nothing is fetched twice. */
export const WALK_SIDE_M = 3600
const DAY = 86_400_000
/** An imagined link joins the nearest street, if one is this close to where it was put. */
export const JOINS_WITHIN_M = 60

/** A street that is not there: from, to, as [lng, lat]. */
export type Link = [[number, number], [number, number]]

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
  /** The same share for the one walk that is drawn, from the centre itself. */
  drawn: number[]
  /** Metres walked per metre of straight line, for the middle one of all streets
   *  300 to 960 m out, in time or not: a long way round must not leave itself out. */
  detour: number | null
  detourRange: [number, number] | null
  /** How many different corners were started from. */
  starts: number
  release: string
  /** Only with imagined links: where they join the streets, their length in metres,
   *  and the same walks without them. */
  what?: { links: Link[]; metres: number[]; reach: number[]; drawn: number[]; detour: number | null }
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
  if (i === k) return sorted[k] // and never Infinity × 0
  return sorted[k] + (sorted[Math.min(k + 1, sorted.length - 1)] - sorted[k]) * (i - k)
}

export function measureWalk(tiles: RawStreets[], centre: [number, number], release: string, startsWithin = STARTS_WITHIN_M, imagined: Link[] = []): CityWalk {
  const half = FORM_WINDOW_M / 2
  const { at, links, edges, rails, degrees, metres } = streetGraph(tiles, centre, FORM_WINDOW_M, TILE_ZOOM)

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
  interface Piece { a: number; b: number; d: number; rest: number; mid: Point; line: Point[]; from: number; to: number; edge: number }
  const pieces: Piece[] = []
  const wide = startsWithin + START_EVERY_M + farthest
  const cut = ({ a, b, m, line }: typeof edges[number], edge: number) => {
    const count = Math.max(1, Math.ceil(m / PIECE_M))
    for (let i = 0; i < count; i++) {
      const d = ((i + 0.5) / count) * m, mid = along(line, null, d).p
      if (Math.abs(mid.x) <= wide && Math.abs(mid.y) <= wide) pieces.push({ a, b, d, rest: m - d, mid, line, from: (i / count) * m, to: ((i + 1) / count) * m, edge })
    }
  }
  edges.forEach((e, i) => cut(e, i))
  /** Where imagined links join a street between its corners: they shorten the walk to its pieces too. */
  const joins = new Map<number, Array<{ node: number; d: number }>>()
  const farOf = (walked: Float64Array, { a, b, d, rest, edge }: Piece) => {
    let far = Math.min(walked[a] + d, walked[b] + rest)
    for (const j of joins.get(edge) ?? []) far = Math.min(far, walked[j.node] + Math.abs(j.d - d))
    return far
  }

  const across = 2 * Math.ceil((farthest + OFF_STREET_M) / CELL_M), edge = (across / 2) * CELL_M, off = Math.ceil(OFF_STREET_M / CELL_M)
  const measureFrom = (first: number) => {
    const walked = walkFrom(first), here = at[first]
    const arrival = new Float64Array(across * across).fill(Infinity)
    const ratios: number[] = []
    for (const piece of pieces) {
      const { mid } = piece, far = farOf(walked, piece), dx = mid.x - here.x, dy = mid.y - here.y, straight = Math.hypot(dx, dy)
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
  const measureAll = () => {
    const all = [...starts].map(measureFrom)
    const sorted = (of: (one: typeof all[number]) => number) => all.map(of).sort((a, b) => a - b)
    const byMinute = Array.from({ length: MAX_MINUTES + 1 }, (_, t) => sorted((one) => one.reach[t]))
    // A street cut off from a start is Infinity: a start with no way round it is
    // still a start, so it stays in the list and only an endless middle is no answer.
    const detours = sorted((one) => one.detour ?? Infinity), middle = quantile(detours, 0.5)
    const known = Number.isFinite(middle) && Number.isFinite(quantile(detours, 0.75))
    return {
      reach: byMinute.map((v) => quantile(v, 0.5)), reachLow: byMinute.map((v) => quantile(v, 0.25)), reachHigh: byMinute.map((v) => quantile(v, 0.75)),
      drawn: all[0].reach, // the centre's own corner is the first start
      detour: known ? middle : null, detourRange: known ? [quantile(detours, 0.25), quantile(detours, 0.75)] as [number, number] : null,
    }
  }

  // With imagined links, first the same walks without them: same starts, same
  // pieces, so a link can only shorten a walk and never lose ground.
  let what: CityWalk['what'], walkedBefore: Float64Array | undefined
  if (imagined.length) {
    const { reach, drawn, detour } = measureAll()
    walkedBefore = walkFrom(start)
    what = { links: [], metres: [], reach, drawn, detour }
    // Never below zero: rounding at a corner gave -1e-13 m, and a walk round it never ended.
    const connect = (a: number, b: number, far: number) => { const m = Math.max(0, far); links[a].push({ to: b, m }); links[b].push({ to: a, m }) }
    /** A new corner on the nearest real street. */
    const join = (end: [number, number], nth: number) => {
      const p = metres(end)
      let best = { off: JOINS_WITHIN_M, edge: -1, d: 0, p }
      edges.forEach(({ line }, edge) => { const here = along(line, p); if (here.off < best.off) best = { ...here, edge } })
      if (best.edge < 0) throw new Error(`no street there: ${nth}`)
      const { a, b, m } = edges[best.edge], node = at.push(best.p) - 1, same = joins.get(best.edge) ?? []
      links.push([])
      connect(node, a, best.d); connect(node, b, m - best.d)
      for (const other of same) connect(node, other.node, Math.abs(other.d - best.d))
      joins.set(best.edge, [...same, { node, d: best.d }])
      return node
    }
    for (const [nth, [from, to]] of imagined.entries()) {
      const a = join(from, nth), b = join(to, nth), m = Math.hypot(at[a].x - at[b].x, at[a].y - at[b].y)
      connect(a, b, m)
      // Its own sides are not counted as ground reached: only what it leads to is.
      what.links.push([degrees(at[a]), degrees(at[b])])
      what.metres.push(m)
    }
  }
  const figures = measureAll()

  // The drawing: the walk from the centre, inside the square.
  const walked = walkFrom(start)
  const byTime = new Map<string, { of: object; lines: GeoJSON.Position[][] }>()
  const quarter = (far: number) => (far <= farthest ? Math.ceil((far / WALK_M_PER_MIN) * 4) / 4 : -1)
  for (const one of pieces) {
    const { mid, line, from, to } = one
    if (Math.abs(mid.x) > half || Math.abs(mid.y) > half) continue
    const t = quarter(farOf(walked, one)), was = walkedBefore ? quarter(Math.min(walkedBefore[one.a] + one.d, walkedBefore[one.b] + one.rest)) : t
    // `was`: the minute it took without the link; 99 when it was out of reach.
    const key = `${t}/${was}`, piece = between(line, from, to).map(degrees), same = byTime.get(key)
    if (same) same.lines.push(piece); else byTime.set(key, { of: { ...(t < 0 ? {} : { t }), ...(was === t ? {} : { was: was < 0 ? 99 : was }) }, lines: [piece] })
  }
  const collect = (lines: GeoJSON.Position[][], properties: object): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates: lines } })
  return {
    streets: { type: 'FeatureCollection', features: [...byTime.values()].map(({ of, lines }) => collect(lines, of)) },
    rails: { type: 'FeatureCollection', features: rails.length ? [collect(rails, {})] : [] },
    start: degrees(at[start]),
    ...figures, starts: starts.size, release, ...(what && { what }),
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
