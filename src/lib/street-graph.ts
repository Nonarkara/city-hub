/**
 * The street network as a graph: corners, and the streets between them. Overture
 * says which streets join, so a bridge over a road is not a crossing. Walking
 * reach (data/city-walk.ts) and space syntax (lib/space-syntax.ts) both read it.
 */
export type Point = { x: number; y: number }

/** One street, or the part of one that a tile holds. Coordinates in tile units. */
export interface RawStreet { id: string; line: Point[]; joints: string[]; rail: boolean }
export interface RawStreets { x: number; y: number; extent: number; streets: RawStreet[]; joints: Map<string, Point> }

/** Metres east and south of the centre throughout; `degrees` turns them back. */
export function streetGraph(tiles: RawStreets[], centre: [number, number], side: number, zoom: number) {
  const n = 2 ** zoom
  const tileM = (40_075_016.686 * Math.cos((centre[1] * Math.PI) / 180)) / n
  const cx = ((centre[0] + 180) / 360) * n
  const cy = ((1 - Math.asinh(Math.tan((centre[1] * Math.PI) / 180)) / Math.PI) / 2) * n
  const half = side / 2
  // Metres east and south of the centre from here on.
  const degrees = (p: Point): [number, number] => [((cx + p.x / tileM) / n) * 360 - 180,
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (cy + p.y / tileM)) / n))) * 180) / Math.PI]

  const metres = ([lng, lat]: [number, number]): Point => ({ x: (((lng + 180) / 360) * n - cx) * tileM,
    y: (((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - cy) * tileM })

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
    const inMetres = (p: Point): Point => ({ x: (tile.x + p.x / e - cx) * tileM, y: (tile.y + p.y / e - cy) * tileM })
    for (const street of tile.streets) {
      for (const line of cutLine(street.line, e)) {
        const m = line.map(inMetres)
        if (street.rail) {
          for (const part of cutLine(m.map((p) => ({ x: p.x + half, y: p.y + half })), side)) rails.push(part.map((p) => degrees({ x: p.x - half, y: p.y - half })))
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
          const here = along(m, inMetres(p))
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
  return { at, links, edges, rails, degrees, metres }
}

export const length = (line: Point[]) => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0), 0)

/** The point on a line nearest to `p`, or the one `d` metres along it. */
export function along(line: Point[], p: Point | null, d = 0): { d: number; off: number; p: Point } {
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
export function between(line: Point[], d0: number, d1: number): Point[] {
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
