/**
 * Lynch's five elements for any city, read from the map tiles that already carry
 * the names (OpenFreeMap's copy of OpenStreetMap). It answers in a second or two
 * and draws the picture; what joins, divides or detaches is measured separately
 * and slowly, in data/city-image.ts.
 *
 * Stand-ins, not anyone's mental map: named main streets, water and railways,
 * named areas, stations and markets, monuments and sights.
 */
import type { CityConfig } from '../config/cities'
import { persistentCachedFetch } from '../lib/persistent-cache'
import { readStreetMap, squareAround, TILE_ZOOM } from './city-form'
import type { CityElement } from './city-image'
import { prepared } from './prepared'

export const WHOLE_SIDE_M = 4000
/** Nearer than this, two of a kind are one place on this map. Same in every city. */
const APART_M = { districts: 450, nodes: 150, landmarks: 60 }

type Point = [number, number]
type Spot = { kind: keyof typeof APART_M; name: string; at: Point; rank: number }
export interface TilePart { lines: Array<{ kind: 'paths' | 'edges'; name: string; line: Point[] }>; spots: Spot[] }
export interface WholeImage {
  collection: GeoJSON.FeatureCollection
  /** Kilometres drawn of the two that are lines, a number of the three that are places. */
  amount: Record<CityElement, number>
}

const metres = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111_320

/** Runs of a line whose pieces lie in the square, so nothing is counted twice or beyond it. */
export function runsInside(line: Point[], inside: (p: Point) => boolean): Point[][] {
  const runs: Point[][] = []
  let open = false
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i]
    if (inside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) {
      if (!open) runs.push([a])
      runs[runs.length - 1].push(b)
      open = true
    } else open = false
  }
  return runs
}

export function assemble(tiles: TilePart[], centre: Point): WholeImage {
  const win = squareAround(centre, WHOLE_SIDE_M)
  const inside = ([lng, lat]: Point) => lng >= win.west && lng <= win.east && lat >= win.south && lat <= win.north
  const features: GeoJSON.Feature[] = []
  const amount = { paths: 0, edges: 0, districts: 0, nodes: 0, landmarks: 0 }
  for (const { kind, name, line } of tiles.flatMap((t) => t.lines)) for (const run of runsInside(line, inside)) {
    for (let i = 1; i < run.length; i++) amount[kind] += metres(run[i - 1], run[i]) / 1000
    features.push({ type: 'Feature', properties: { kind, name }, geometry: { type: 'LineString', coordinates: run } })
  }
  // The more important of two neighbours stays, where it was mapped.
  const kept: Spot[] = []
  for (const spot of tiles.flatMap((t) => t.spots).filter((s) => inside(s.at)).sort((a, b) => a.rank - b.rank)) {
    // Two lines meeting at one station are one place, however far apart their marks.
    if (kept.some((k) => k.kind === spot.kind && metres(k.at, spot.at) < (k.name === spot.name ? 600 : APART_M[spot.kind]))) continue
    kept.push(spot)
    amount[spot.kind]++
    features.push({ type: 'Feature', properties: { kind: spot.kind, name: spot.name, rank: spot.rank }, geometry: { type: 'Point', coordinates: spot.at } })
  }
  return { collection: { type: 'FeatureCollection', features }, amount }
}

const AREA_RANK: Record<string, number> = { suburb: 0, quarter: 1, neighbourhood: 2 }

export function fetchWholeImage(city: Pick<CityConfig, 'center'>): Promise<WholeImage> {
  const key = `form/whole-image/v1/${city.center.join()}`
  return persistentCachedFetch(key, () => prepared(key, async () => {
    const tiles = await readStreetMap(city.center, (layers, x, y): TilePart => {
      const lines: TilePart['lines'] = [], spots: Spot[] = []
      const n = 2 ** TILE_ZOOM
      const each = (name: string, take: (p: Record<string, unknown>, label: string, shapes: () => Point[][]) => void) => {
        const layer = layers[name]
        for (let i = 0; i < (layer?.length ?? 0); i++) {
          const f = layer.feature(i), e = f.extent
          const shapes = () => f.loadGeometry().flatMap((part) => {
            const raw = part.map((p): Point => [p.x, p.y])
            // A tile carries a margin of its neighbours; the neighbours bring their own.
            const own = f.type === 1 ? raw.filter(([px, py]) => px >= 0 && py >= 0 && px < e && py < e).map((p) => [p]) : runsInside(raw, ([px, py]) => px > 0 && py > 0 && px < e && py < e)
            return own.map((run) => run.map(([px, py]): Point => [((x + px / e) / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / e)) / n))) * 180) / Math.PI]))
          })
          take(f.properties, String(f.properties['name:en'] ?? f.properties['name:latin'] ?? f.properties.name ?? ''), shapes)
        }
      }
      const draw = (kind: 'paths' | 'edges', name: string, shapes: Point[][]) => { for (const line of shapes) lines.push({ kind, name, line }) }
      const mark = (kind: Spot['kind'], name: string, rank: number, shapes: Point[][]) => { for (const [at] of shapes) spots.push({ kind, name, at, rank }) }
      each('transportation_name', (p, name, shapes) => {
        if (name && (/^(trunk|primary|secondary|tertiary)$/.test(String(p.class)) || p.subclass === 'pedestrian')) draw('paths', name, shapes())
      })
      each('waterway', (p, name, shapes) => { if (/^(river|canal)$/.test(String(p.class)) && p.brunnel !== 'tunnel') draw('edges', name || String(p.class), shapes()) })
      each('transportation', (p, _, shapes) => { if (p.class === 'rail' && p.subclass === 'rail' && !p.service && p.brunnel !== 'tunnel') draw('edges', 'Railway', shapes()) })
      each('water', (p, _, shapes) => { if (p.class === 'ocean') draw('edges', 'Coastline', shapes()) })
      each('place', (p, name, shapes) => { const rank = AREA_RANK[String(p.class)]; if (name && rank !== undefined) mark('districts', name, rank * 1000 + Number(p.rank ?? 99), shapes()) })
      each('poi', (p, name, shapes) => {
        const c = String(p.class), s = String(p.subclass), rank = Number(p.rank ?? 999)
        if (!name) return
        if (/^(station|subway|bus_station|marketplace)$/.test(s)) mark('nodes', name, rank + (s === 'marketplace' ? 1000 : 0), shapes())
        else if (/^(monument|castle|museum)$/.test(c) || (c === 'attraction' && /^(attraction|viewpoint)$/.test(s))) mark('landmarks', name, rank, shapes())
      })
      return { lines, spots }
    }, WHOLE_SIDE_M)
    const whole = assemble(tiles, city.center)
    // A city centre with no named street is a hole in the data, not a city.
    if (!whole.amount.paths) throw new Error('No named streets in this square')
    return whole
  }), 86_400_000)
}
