/**
 * Space syntax, after Bill Hillier: how the shape of a street network alone
 * spreads movement over it.
 *
 * Angular segment analysis. People tend to take the way with the least turning,
 * so the way from street to street here is the one that turns least, within a
 * walk of RADIUS_M. Every street near enough is joined to every other:
 *   choice       how many of those ways pass along a street   (movement through)
 *   integration  how little turning reaches it from around it (movement to)
 * Both are normalised as in Hillier, Yang and Turner (2012), so that a dense city
 * and a loose one can be read on one scale.
 *
 * Conservation law: a way of k streets passes along k - 2 of them, so choice
 * added up over all streets equals the streets passed added up over all ways.
 *
 * It is a model of the network, not a count of people. Shops, stations, offices
 * and crowds are not in it.
 */
import { streetGraph, type Point, type RawStreets } from './street-graph'

/** Ten minutes on foot. */
export const RADIUS_M = 800
/** Ways drawn by lot from all of them, for the picture. */
const TRIPS = 5000

export interface Street { line: GeoJSON.Position[]; m: number; choice: number; nach: number; nain: number; turns: number; near: number }
export interface CitySyntax {
  streets: GeoJSON.FeatureCollection
  count: number
  /** Share of the distance walked in passing on the busiest tenth of street length, %. */
  top10: number
  /** The same share (0 to 100) on the busiest 0, 5, … 100% of length. */
  curve: number[]
  /** Right angles turned from a street to the others near it, on average. */
  turns: number
  /** Streets within the walk, on average. */
  near: number
  /** Ways drawn evenly from all of them, as [lng, lat, metres from the start]. */
  trips: Array<Array<[number, number, number]>>
  release: string
}

const bearing = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
const turn = (a: number, b: number) => Math.abs(((b - a + 540) % 360) - 180)

/** The line without its wobble: any point within 4 m of the straight way past it
 *  goes. Otherwise the rounding of the map tile would count as turning. */
function smooth(line: Point[]): Point[] {
  const a = line[0], b = line[line.length - 1], m = Math.hypot(b.x - a.x, b.y - a.y)
  let far = 4, at = 0
  for (let i = 1; i < line.length - 1; i++) {
    const p = line[i], f = m ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (m * m))) : 0
    const off = Math.hypot(a.x + f * (b.x - a.x) - p.x, a.y + f * (b.y - a.y) - p.y)
    if (off > far) { far = off; at = i }
  }
  return at ? [...smooth(line.slice(0, at + 1)).slice(0, -1), ...smooth(line.slice(at))] : [a, b]
}

export function measureSyntax(tiles: RawStreets[], centre: [number, number], side: number, zoom: number, release: string): CitySyntax {
  const { at, links, edges: all, degrees } = streetGraph(tiles, centre, side, zoom)
  // The largest connected part only: a few paths joined to nothing would score
  // high for being the best way among themselves.
  const part = new Int32Array(at.length).fill(-1)
  let main = -1, largest = 0
  at.forEach((_, first) => {
    if (part[first] >= 0) return
    const queue = [first]
    part[first] = first
    for (let k = 0; k < queue.length; k++) for (const { to } of links[queue[k]]) if (part[to] < 0) { part[to] = first; queue.push(to) }
    if (queue.length > largest) { largest = queue.length; main = first }
  })
  const edges = all.filter((e) => part[e.a] === main)

  // A corner where only two streets meet is not a choice: they are one street.
  const ends: number[][] = at.map(() => [])
  edges.forEach((e, i) => { ends[e.a].push(i); ends[e.b].push(i) })
  const used = new Uint8Array(edges.length)
  const segs: Array<{ a: number; b: number; line: Point[]; m: number; out: [number, number]; into: [number, number]; bend: number }> = []
  const chain = (from: number, first: number) => {
    let node = from, edge = first, m = 0
    const line: Point[] = []
    for (;;) {
      used[edge] = 1
      const e = edges[edge], ahead = e.a === node
      line.push(...(ahead ? e.line : [...e.line].reverse()).slice(line.length ? 1 : 0))
      m += e.m
      node = ahead ? e.b : e.a
      const next = ends[node].length === 2 ? ends[node].find((i) => !used[i]) : undefined
      if (next === undefined) break
      edge = next
    }
    const s = smooth(line), last = s.length - 1
    let bend = 0
    for (let i = 1; i < last; i++) bend += turn(bearing(s[i - 1], s[i]), bearing(s[i], s[i + 1]))
    // Heading out of each end, and heading in at it.
    segs.push({ a: from, b: node, line, m, bend, out: [bearing(s[last - 1], s[last]), bearing(s[1], s[0])], into: [bearing(s[0], s[1]), bearing(s[last], s[last - 1])] })
  }
  ends.forEach((list, node) => { if (list.length !== 2) for (const i of list) if (!used[i]) chain(node, i) })

  // A state is a street and the way along it: 2i from a to b, 2i + 1 back.
  const n = segs.length, arriving: number[][] = at.map(() => [])
  segs.forEach((s, i) => { arriving[s.a].push(2 * i); arriving[s.b].push(2 * i + 1) })
  const next = Array.from({ length: 2 * n }, (_, state) => {
    const s = segs[state >> 1], node = state & 1 ? s.a : s.b
    return arriving[node].filter((t) => t >> 1 !== state >> 1).map((t) => ({
      to: t,
      cost: Math.round(turn(s.out[state & 1], segs[t >> 1].into[t & 1]) + (s.bend + segs[t >> 1].bend) / 2),
      m: (s.m + segs[t >> 1].m) / 2,
    }))
  })

  const choice = new Float64Array(n), depth = new Float64Array(n), near = new Int32Array(n)
  const best = new Int32Array(2 * n), walked = new Float64Array(2 * n), from = new Int32Array(2 * n), carried = new Int32Array(2 * n)
  const isEnd = new Uint8Array(2 * n), stamp = new Int32Array(2 * n).fill(-1), done = new Int32Array(2 * n).fill(-1), met = new Int32Array(n).fill(-1)
  const trips: number[][] = []
  let pairs = 0, seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let origin = 0; origin < n; origin++) {
    const buckets: number[][] = [[2 * origin, 2 * origin + 1]], order: number[] = []
    for (const s of buckets[0]) { stamp[s] = origin; best[s] = 0; walked[s] = 0; from[s] = -1 }
    met[origin] = origin
    for (let cost = 0; cost < buckets.length; cost++) {
      const bucket = buckets[cost]
      if (bucket) for (let k = 0; k < bucket.length; k++) {
        const s = bucket[k]
        if (done[s] === origin || best[s] !== cost) continue
        done[s] = origin
        order.push(s)
        carried[s] = 0
        isEnd[s] = 0
        if (met[s >> 1] !== origin) {
          met[s >> 1] = origin
          isEnd[s] = carried[s] = 1
          near[origin]++
          depth[origin] += cost / 90
          // Every way has the same chance of being one of those kept.
          const slot = pairs < TRIPS ? pairs : Math.floor(random() * (pairs + 1))
          if (slot < TRIPS) { const way: number[] = []; for (let w = s; w >= 0; w = from[w]) way.push(w); trips[slot] = way.reverse() }
          pairs++
        }
        for (const { to, cost: c, m } of next[s]) {
          const d = walked[s] + m, total = cost + c
          if (d > RADIUS_M || done[to] === origin || (stamp[to] === origin && best[to] <= total)) continue
          stamp[to] = origin; best[to] = total; walked[to] = d; from[to] = s
          ;(buckets[total] ??= []).push(to)
        }
      }
    }
    for (let k = order.length - 1; k >= 0; k--) {
      const s = order[k]
      if (from[s] < 0) continue
      choice[s >> 1] += (carried[s] - isEnd[s]) / 2 // there and back is one pair
      carried[from[s]] += carried[s]
    }
  }

  const half = side / 2 - RADIUS_M // the square that is shown
  const here = (p: Point) => Math.abs(p.x) <= half && Math.abs(p.y) <= half
  const streets = segs.flatMap((s, i): Street[] => (s.line.some(here) && near[i] > 0 ? [{
    line: s.line.map(degrees), m: s.m, choice: choice[i], near: near[i], turns: depth[i] / near[i],
    nach: Math.log10(choice[i] + 1) / Math.log10(depth[i] + 3), nain: near[i] ** 1.2 / (depth[i] + 2),
  }] : []))
  if (!streets.length) throw new Error('No streets in this square')
  const metres = streets.reduce((sum, s) => sum + s.m, 0), passing = streets.reduce((sum, s) => sum + s.choice * s.m, 0)
  const ranked = [...streets].sort((a, b) => b.choice - a.choice)
  const curve = Array.from({ length: 21 }, (_, k) => {
    let left = (metres * k) / 20, got = 0
    for (const s of ranked) { const m = Math.min(left, s.m); got += m * s.choice; left -= m; if (left <= 0) break }
    return passing ? (got / passing) * 100 : 0
  })
  return {
    streets: { type: 'FeatureCollection', features: streets.map((s): GeoJSON.Feature => ({
      type: 'Feature', properties: { through: s.nach, to: s.nain }, geometry: { type: 'LineString', coordinates: s.line },
    })) },
    count: streets.length, top10: curve[2], curve, release,
    turns: streets.reduce((sum, s) => sum + s.turns, 0) / streets.length,
    near: streets.reduce((sum, s) => sum + s.near, 0) / streets.length,
    trips: trips.filter((way) => way.some((s) => segs[s >> 1].line.some(here))).map((way) => {
      let gone = 0
      const line = way.flatMap((s) => { const l = segs[s >> 1].line; return s & 1 ? [...l].reverse() : l })
      return line.map((p, i): [number, number, number] => { if (i) gone += Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y); return [...degrees(p), gone] })
    }),
  }
}
