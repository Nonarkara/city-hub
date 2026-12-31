/**
 * ASCII DXF of one measured square, in metres, for Rhino or AutoCAD.
 *
 * DXF 2007 (AC1021, UTF-8) so Thai and Chinese names survive. $INSUNITS = 6
 * (metres), $MEASUREMENT = 1. Origin is the place centre; +X east, +Y north,
 * +Z up. Longitude and latitude are never drawing units.
 *
 * Heights that nobody recorded stay missing: the 4.5 m shade assumption is
 * never written, and a null height is never stored as 0.
 */
import { APP_VERSION, type CityCooked } from './cooked-export'
import { sideOf } from '../data/city-form'
import { fromLocal, localMetres, median, sampleGrid, TERRAIN_LABEL } from './terrain-contours'
import type { PlaceTerrain } from './terrain-load'

export const DXF_VERSION = 'AC1021'
export const CAD_LAYERS = [
  'BUILDINGS_RECORDED', 'BUILDINGS_ESTIMATED', 'BUILDINGS_HEIGHT_MISSING',
  'CONTOURS', 'CONTOURS_INDEX', 'STREETS', 'TRANSIT_STOPS', 'STUDY_BOUNDARY', 'CREDITS',
] as const

export type VerticalMode = 'terrain' | 'flat'
export type LayerStatus = 'available' | 'partial' | 'missing'

type XY = [number, number]
type XYZ = [number, number, number]
type Ring = XY[]

export interface CadCounts {
  recorded: number
  estimated: number
  missing: number
  skipped: number
  anomalies: string[]
}

export interface CadPlaceMeta {
  name: string
  id: string
  centre: [number, number]
  square_size: number
  axes: string
  vertical_mode: VerticalMode
  vertical_origin: number | null
  export_date: string
  app_version: string
  layers: Record<string, LayerStatus>
  sources: Array<{ name: string; url: string | null; release: string | null; licence: string; attribution: string }>
  counts: CadCounts
  dxf: string
  notes: string[]
}

export interface CadPackage {
  files: Array<{ name: string; text: string }>
  metadata: { places: CadPlaceMeta[]; app_version: string; export_date: string }
  zipName: string
}

const finite = (n: number) => Number.isFinite(n)
const fmt = (n: number) => {
  if (!finite(n)) throw new Error('non-finite coordinate')
  return (Math.round(n * 1000) / 1000).toString()
}

class Dxf {
  private lines: string[] = []
  handle = 1
  next() { return (this.handle++).toString(16).toUpperCase() }
  pair(code: number | string, value: string | number) { this.lines.push(String(code), String(value)) }
  text() { return this.lines.join('\n') + '\n' }
}

function header(dxf: Dxf) {
  dxf.pair(0, 'SECTION'); dxf.pair(2, 'HEADER')
  dxf.pair(9, '$ACADVER'); dxf.pair(1, DXF_VERSION)
  dxf.pair(9, '$INSUNITS'); dxf.pair(70, 6)
  dxf.pair(9, '$MEASUREMENT'); dxf.pair(70, 1)
  dxf.pair(9, '$HANDSEED'); dxf.pair(5, 'FFFFFF')
  dxf.pair(0, 'ENDSEC')
}

function tables(dxf: Dxf) {
  dxf.pair(0, 'SECTION'); dxf.pair(2, 'TABLES')
  dxf.pair(0, 'TABLE'); dxf.pair(2, 'LAYER'); dxf.pair(5, dxf.next()); dxf.pair(100, 'AcDbSymbolTable'); dxf.pair(70, CAD_LAYERS.length)
  for (const name of CAD_LAYERS) {
    dxf.pair(0, 'LAYER'); dxf.pair(5, dxf.next()); dxf.pair(100, 'AcDbSymbolTableRecord'); dxf.pair(100, 'AcDbLayerTableRecord')
    dxf.pair(2, name); dxf.pair(70, 0); dxf.pair(62, 7); dxf.pair(6, 'CONTINUOUS')
  }
  dxf.pair(0, 'ENDTAB')
  dxf.pair(0, 'ENDSEC')
}

function entity(dxf: Dxf, kind: string, layer: string) {
  dxf.pair(0, kind); dxf.pair(5, dxf.next()); dxf.pair(100, 'AcDbEntity'); dxf.pair(8, layer)
}

function face(dxf: Dxf, layer: string, a: XYZ, b: XYZ, c: XYZ, d?: XYZ) {
  const q = d ?? c
  entity(dxf, '3DFACE', layer); dxf.pair(100, 'AcDbFace')
  dxf.pair(10, fmt(a[0])); dxf.pair(20, fmt(a[1])); dxf.pair(30, fmt(a[2]))
  dxf.pair(11, fmt(b[0])); dxf.pair(21, fmt(b[1])); dxf.pair(31, fmt(b[2]))
  dxf.pair(12, fmt(c[0])); dxf.pair(22, fmt(c[1])); dxf.pair(32, fmt(c[2]))
  dxf.pair(13, fmt(q[0])); dxf.pair(23, fmt(q[1])); dxf.pair(33, fmt(q[2]))
}

function polyline3(dxf: Dxf, layer: string, pts: XYZ[], closed = false) {
  if (pts.length < 2) return
  entity(dxf, 'POLYLINE', layer); dxf.pair(100, 'AcDb3dPolyline'); dxf.pair(66, 1); dxf.pair(70, closed ? 9 : 8)
  dxf.pair(10, 0); dxf.pair(20, 0); dxf.pair(30, 0)
  for (const p of pts) {
    entity(dxf, 'VERTEX', layer); dxf.pair(100, 'AcDbVertex'); dxf.pair(100, 'AcDb3dPolylineVertex')
    dxf.pair(10, fmt(p[0])); dxf.pair(20, fmt(p[1])); dxf.pair(30, fmt(p[2])); dxf.pair(70, 32)
  }
  entity(dxf, 'SEQEND', layer)
}

function point(dxf: Dxf, layer: string, p: XYZ) {
  entity(dxf, 'POINT', layer); dxf.pair(100, 'AcDbPoint')
  dxf.pair(10, fmt(p[0])); dxf.pair(20, fmt(p[1])); dxf.pair(30, fmt(p[2]))
}

function text(dxf: Dxf, layer: string, p: XY, value: string, height = 8) {
  entity(dxf, 'TEXT', layer); dxf.pair(100, 'AcDbText')
  dxf.pair(10, fmt(p[0])); dxf.pair(20, fmt(p[1])); dxf.pair(30, 0)
  dxf.pair(40, height); dxf.pair(1, value)
}

const area = (ring: Ring) => ring.reduce((s, p, i) => {
  const q = ring[(i + 1) % ring.length]
  return s + p[0] * q[1] - q[0] * p[1]
}, 0) / 2

function cleanRing(coords: number[][]): Ring | null {
  const pts: Ring = []
  for (const c of coords) {
    if (!finite(c[0]) || !finite(c[1])) return null
    const p: XY = [c[0], c[1]]
    const last = pts[pts.length - 1]
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p)
  }
  if (pts.length >= 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop()
  if (pts.length < 3 || Math.abs(area(pts)) < 1e-4) return null
  return pts
}

function ensureWinding(ring: Ring, ccw: boolean): Ring {
  const a = area(ring)
  return (ccw ? a < 0 : a > 0) ? [...ring].reverse() : ring
}

function pointInRing(p: XY, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function pointInPolygon(p: XY, rings: Ring[]): boolean {
  if (!rings.length || !pointInRing(p, rings[0])) return false
  return !rings.slice(1).some((h) => pointInRing(p, h))
}

function centroid(ring: Ring): XY {
  let x = 0, y = 0
  for (const p of ring) { x += p[0]; y += p[1] }
  return [x / ring.length, y / ring.length]
}

function insidePoint(rings: Ring[]): XY {
  const c = centroid(rings[0])
  if (pointInPolygon(c, rings)) return c
  for (const p of rings[0]) {
    const q: XY = [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2]
    if (pointInPolygon(q, rings)) return q
  }
  return rings[0][0]
}

/** Bridge holes into the outer ring, then ear-clip. Courtyards stay empty. */
export function triangulate(outer: Ring, holes: Ring[]): Array<[XY, XY, XY]> {
  let poly = ensureWinding(outer, true)
  const hs = holes.map((h) => ensureWinding(h, false)).sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])))
  for (const hole of hs) poly = bridge(poly, hole)
  return earClip(poly)
}

function bridge(outer: Ring, hole: Ring): Ring {
  let hi = 0
  for (let i = 1; i < hole.length; i++) if (hole[i][0] > hole[hi][0] || (hole[i][0] === hole[hi][0] && hole[i][1] > hole[hi][1])) hi = i
  const hp = hole[hi]
  let best = 0, bestD = Infinity
  for (let i = 0; i < outer.length; i++) {
    const d = (outer[i][0] - hp[0]) ** 2 + (outer[i][1] - hp[1]) ** 2
    if (d < bestD) { bestD = d; best = i }
  }
  const out: Ring = []
  for (let i = 0; i <= best; i++) out.push(outer[i])
  for (let k = 0; k <= hole.length; k++) out.push(hole[(hi + k) % hole.length])
  for (let i = best; i < outer.length; i++) out.push(outer[i])
  return out
}

function earClip(poly: Ring): Array<[XY, XY, XY]> {
  const pts = poly.map((p, i) => ({ p, i }))
  const tris: Array<[XY, XY, XY]> = []
  const left = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const same = (p: XY, q: XY) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9
  const inTri = (p: XY, a: XY, b: XY, c: XY) => {
    if (same(p, a) || same(p, b) || same(p, c)) return false
    const s1 = left(a, b, p), s2 = left(b, c, p), s3 = left(c, a, p)
    return s1 > 1e-9 && s2 > 1e-9 && s3 > 1e-9
  }
  let guard = 0
  while (pts.length > 3 && guard++ < 10_000) {
    let clipped = false
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length].p, b = pts[i].p, c = pts[(i + 1) % pts.length].p
      if (left(a, b, c) <= 1e-12) continue
      if (pts.some((q, j) => j !== i && j !== (i + pts.length - 1) % pts.length && j !== (i + 1) % pts.length && inTri(q.p, a, b, c))) continue
      tris.push([a, b, c])
      pts.splice(i, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (pts.length === 3) tris.push([pts[0].p, pts[1].p, pts[2].p])
  return tris
}

export function triangleArea(tris: Array<[XY, XY, XY]>): number {
  return tris.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0)
}

function toLocalRing(coords: number[][], centre: [number, number]): Ring | null {
  const ring: number[][] = coords.map(([lng, lat]) => localMetres([lng, lat], centre))
  return cleanRing(ring)
}

function polygonsOf(geometry: GeoJSON.Geometry | null): number[][][][] {
  if (!geometry) return []
  if (geometry.type === 'Polygon') return [geometry.coordinates]
  if (geometry.type === 'MultiPolygon') return geometry.coordinates
  return []
}

function clipLineToSquare(coords: number[][], centre: [number, number], half: number): XYZ[][] {
  const pts = coords.map(([lng, lat]) => localMetres([lng, lat], centre)).filter((p) => finite(p[0]) && finite(p[1]))
  const out: XYZ[][] = []
  let cur: XYZ[] = []
  const clip = (a: XY, b: XY): [XY, XY] | null => {
    let [x0, y0] = a, [x1, y1] = b
    const code = (x: number, y: number) => (x < -half ? 1 : 0) | (x > half ? 2 : 0) | (y < -half ? 4 : 0) | (y > half ? 8 : 0)
    for (let n = 0; n < 8; n++) {
      const c0 = code(x0, y0), c1 = code(x1, y1)
      if (!(c0 | c1)) return [[x0, y0], [x1, y1]]
      if (c0 & c1) return null
      const c = c0 || c1
      let x = 0, y = 0
      if (c & 8) { x = x0 + ((x1 - x0) * (half - y0)) / (y1 - y0); y = half }
      else if (c & 4) { x = x0 + ((x1 - x0) * (-half - y0)) / (y1 - y0); y = -half }
      else if (c & 2) { y = y0 + ((y1 - y0) * (half - x0)) / (x1 - x0); x = half }
      else { y = y0 + ((y1 - y0) * (-half - x0)) / (x1 - x0); x = -half }
      if (c === c0) { x0 = x; y0 = y } else { x1 = x; y1 = y }
    }
    return null
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const hit = clip(pts[i], pts[i + 1])
    if (!hit) { if (cur.length >= 2) out.push(cur); cur = []; continue }
    if (!cur.length) cur.push([hit[0][0], hit[0][1], 0])
    cur.push([hit[1][0], hit[1][1], 0])
  }
  if (cur.length >= 2) out.push(cur)
  return out
}

function heightKind(props: GeoJSON.GeoJsonProperties): { kind: 'recorded' | 'estimated' | 'missing'; h: number | null; base: number } {
  const raw = props?.h
  const h = typeof raw === 'number' && finite(raw) && raw > 0 ? raw : null
  const src = typeof props?.src === 'string' ? props.src : null
  const baseRaw = props?.base
  const base = typeof baseRaw === 'number' && finite(baseRaw) && baseRaw > 0 ? baseRaw : 0
  if (h == null || !src || src === 'assumed') return { kind: 'missing', h: null, base }
  if (src === 'height') return { kind: 'recorded', h, base }
  if (src === 'floors' || src === 'satellite' || src === 'estimated') return { kind: 'estimated', h, base }
  return { kind: 'missing', h: null, base }
}

function groundOf(rings: Ring[], centre: [number, number], mode: VerticalMode, terrain: PlaceTerrain | null, origin: number): number {
  if (mode !== 'terrain' || !terrain) return 0
  const samples: number[] = []
  const grid = terrain.grid
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) {
    const lng = grid.west + (x / Math.max(1, grid.width - 1)) * (grid.east - grid.west)
    const lat = grid.north - (y / Math.max(1, grid.height - 1)) * (grid.north - grid.south)
    const local = localMetres([lng, lat], centre)
    if (!pointInPolygon(local, rings)) continue
    const z = grid.elevations[y * grid.width + x]
    if (z != null && finite(z)) samples.push(z)
  }
  const mid = median(samples)
  if (mid != null) return mid - origin
  const at = insidePoint(rings)
  const [lng, lat] = fromLocal(at[0], at[1], centre)
  const z = sampleGrid(grid, lng, lat)
  return z != null && finite(z) ? z - origin : 0
}

function walls(dxf: Dxf, layer: string, ring: Ring, z0: number, z1: number) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length]
    face(dxf, layer, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1])
  }
}

function cap(dxf: Dxf, layer: string, rings: Ring[], z: number, up: boolean) {
  const tris = triangulate(rings[0], rings.slice(1))
  for (const [a, b, c] of tris) {
    if (up) face(dxf, layer, [a[0], a[1], z], [b[0], b[1], z], [c[0], c[1], z])
    else face(dxf, layer, [a[0], a[1], z], [c[0], c[1], z], [b[0], b[1], z])
  }
}

function outline(dxf: Dxf, layer: string, rings: Ring[], z: number) {
  for (const ring of rings) polyline3(dxf, layer, ring.map((p) => [p[0], p[1], z]), true)
}

export function terrainOrigin(terrain: PlaceTerrain | null, centre: [number, number]): number | null {
  if (!terrain) return null
  const z = sampleGrid(terrain.grid, centre[0], centre[1])
  return z != null && finite(z) ? z : null
}

export function buildPlaceDxf(
  cooked: CityCooked,
  opts: { mode: VerticalMode; terrain: PlaceTerrain | null; exportedOn: string; includeContours: boolean },
): { dxf: string; meta: CadPlaceMeta } {
  const city = cooked.city
  const centre = city.center
  const side = sideOf(city)
  const half = side / 2
  const complete = !!opts.terrain?.complete
  const mode: VerticalMode = opts.mode === 'terrain' && complete ? 'terrain' : 'flat'
  const origin = mode === 'terrain' ? terrainOrigin(opts.terrain, centre) : (opts.terrain ? terrainOrigin(opts.terrain, centre) : null)
  const dxf = new Dxf()
  header(dxf)
  tables(dxf)
  dxf.pair(0, 'SECTION'); dxf.pair(2, 'ENTITIES')

  const counts: CadCounts = { recorded: 0, estimated: 0, missing: 0, skipped: 0, anomalies: [] }
  const layers: Record<string, LayerStatus> = Object.fromEntries(CAD_LAYERS.map((l) => [l, 'missing']))

  if (cooked.buildings) {
    for (const f of cooked.buildings.solids.features) {
      const polys = polygonsOf(f.geometry)
      if (!polys.length) { counts.skipped++; continue }
      const info = heightKind(f.properties)
      for (const poly of polys) {
        const rings: Ring[] = []
        for (const raw of poly) {
          const ring = toLocalRing(raw, centre)
          if (!ring) { counts.skipped++; continue }
          rings.push(ring)
        }
        if (!rings.length) continue
        const ground = groundOf(rings, centre, mode, opts.terrain, origin ?? 0)
        const top = info.h != null ? ground + info.h : ground
        const bottom = ground + info.base
        const invalidBase = info.h != null && bottom >= top
        if (info.kind === 'missing' || invalidBase || info.h == null) {
          outline(dxf, 'BUILDINGS_HEIGHT_MISSING', rings, ground)
          counts.missing++
          if (invalidBase) counts.anomalies.push(`${city.name}: a raised part has base ${info.base} m at or above height ${info.h} m; exported as a flat outline.`)
        } else {
          const layer = info.kind === 'recorded' ? 'BUILDINGS_RECORDED' : 'BUILDINGS_ESTIMATED'
          for (const ring of rings) walls(dxf, layer, ring, bottom, top)
          cap(dxf, layer, rings, top, true)
          cap(dxf, layer, rings, bottom, false)
          if (info.kind === 'recorded') counts.recorded++
          else counts.estimated++
        }
      }
    }
    layers.BUILDINGS_RECORDED = counts.recorded ? 'available' : 'missing'
    layers.BUILDINGS_ESTIMATED = counts.estimated ? 'available' : (cooked.buildings ? 'available' : 'missing')
    layers.BUILDINGS_HEIGHT_MISSING = counts.missing ? 'available' : (cooked.buildings ? 'available' : 'missing')
    if (!counts.recorded && !counts.estimated && !counts.missing) {
      layers.BUILDINGS_RECORDED = layers.BUILDINGS_ESTIMATED = layers.BUILDINGS_HEIGHT_MISSING = 'missing'
    }
  }

  let streetN = 0
  if (cooked.walk) {
    for (const f of cooked.walk.streets.features) {
      const g = f.geometry
      const lines = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []
      for (const line of lines) for (const clipped of clipLineToSquare(line, centre, half)) {
        polyline3(dxf, 'STREETS', clipped)
        streetN++
      }
    }
    layers.STREETS = streetN ? 'available' : 'missing'
  }

  let stopN = 0
  if (cooked.stops) {
    for (const f of cooked.stops.points.features) {
      if (f.geometry?.type !== 'Point') continue
      const [x, y] = localMetres(f.geometry.coordinates as [number, number], centre)
      if (Math.abs(x) > half || Math.abs(y) > half) continue
      const z = mode === 'terrain' && opts.terrain ? ((sampleGrid(opts.terrain.grid, f.geometry.coordinates[0], f.geometry.coordinates[1]) ?? origin ?? 0) - (origin ?? 0)) : 0
      point(dxf, 'TRANSIT_STOPS', [x, y, finite(z) ? z : 0])
      stopN++
    }
    layers.TRANSIT_STOPS = stopN ? 'available' : 'missing'
  }

  const square: XYZ[] = [[-half, -half, 0], [half, -half, 0], [half, half, 0], [-half, half, 0]]
  polyline3(dxf, 'STUDY_BOUNDARY', square, true)
  layers.STUDY_BOUNDARY = 'available'

  const wantContours = opts.includeContours && complete && !!opts.terrain
  if (wantContours && opts.terrain) {
    const rel = (z: number) => z - (origin ?? 0)
    let n = 0, ni = 0
    for (const line of opts.terrain.contours.lines) {
      const pts: XYZ[] = line.coordinates.map(([lng, lat]): XYZ => {
        const [x, y] = localMetres([lng, lat], centre)
        return [x, y, rel(line.elevation)]
      }).filter((p) => p.every(finite))
      if (pts.length < 2) continue
      polyline3(dxf, line.index ? 'CONTOURS_INDEX' : 'CONTOURS', pts)
      if (line.index) ni++; else n++
    }
    layers.CONTOURS = n || ni ? (opts.terrain.contours.partial ? 'partial' : 'available') : (opts.terrain.contours.empty === 'flat' ? 'available' : 'missing')
    layers.CONTOURS_INDEX = ni ? (opts.terrain.contours.partial ? 'partial' : 'available') : layers.CONTOURS
  } else {
    layers.CONTOURS = 'missing'
    layers.CONTOURS_INDEX = 'missing'
  }

  const creditX = -half
  let creditY = -half - 20
  const credits = [
    `${city.name} (${city.id})`,
    `Units: metres. Origin: place centre. +X east, +Y north, +Z up.`,
    `North is +Y. Square: ${side} × ${side} m.`,
    `Vertical mode: ${mode === 'terrain' ? 'on terrain' : 'flat base'}${origin != null ? `; centre terrain ${fmt(origin)} m` : ''}.`,
    `Buildings: ${counts.recorded} recorded heights, ${counts.estimated} estimated, ${counts.missing} missing. Skipped geometry: ${counts.skipped}.`,
    `Sources: © OpenStreetMap contributors (ODbL, https://www.openstreetmap.org/copyright); Overture Maps.`,
    opts.terrain ? `Terrain: ${TERRAIN_LABEL}. ${opts.terrain.packed.attribution}. Zoom ${opts.terrain.packed.zoom}; native resolution ${opts.terrain.packed.nativeResolutionM ?? 'not available'} m.` : 'Terrain: not available. Contours omitted.',
    `Exported ${opts.exportedOn}. City Hub ${APP_VERSION}.`,
    ...counts.anomalies,
  ]
  for (const line of credits) { text(dxf, 'CREDITS', [creditX, creditY], line, 6); creditY -= 10 }
  layers.CREDITS = 'available'

  dxf.pair(0, 'ENDSEC')
  dxf.pair(0, 'EOF')

  const osmDate = cooked.buildings?.coverage.osmDate ?? cooked.walk?.release ?? null
  const meta: CadPlaceMeta = {
    name: city.name,
    id: city.id,
    centre,
    square_size: side,
    axes: 'origin = place centre; +X east, +Y north, +Z up; metres',
    vertical_mode: mode,
    vertical_origin: origin,
    export_date: opts.exportedOn,
    app_version: APP_VERSION,
    layers,
    sources: [
      { name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright', release: osmDate, licence: 'ODbL', attribution: '© OpenStreetMap contributors' },
      { name: 'Overture Maps', url: 'https://overturemaps.org', release: osmDate, licence: 'ODbL / CDLA depending on theme', attribution: 'Overture Maps Foundation' },
      ...(opts.terrain ? [{
        name: 'Mapzen / AWS Terrain Tiles',
        url: 'https://registry.opendata.aws/terrain-tiles/',
        release: opts.terrain.packed.acquired,
        licence: opts.terrain.packed.sources.map((s) => s.licence).join('; ') || 'not available',
        attribution: opts.terrain.packed.attribution,
      }] : [{ name: 'Mapzen / AWS Terrain Tiles', url: 'https://registry.opendata.aws/terrain-tiles/', release: null, licence: 'not available', attribution: 'not available' }]),
    ],
    counts,
    dxf: `cityhub-${city.id}.dxf`,
    notes: [
      mode === 'flat' && opts.mode === 'terrain' ? 'Terrain did not cover the whole square, so buildings sit on a flat base and contours are omitted.' : '',
      !opts.terrain ? 'Terrain data missing. Contours omitted. Flat base only.' : '',
      opts.terrain?.contours.partial ? 'Terrain coverage is partial; relief figures cover only the available samples.' : '',
    ].filter(Boolean),
  }
  return { dxf: dxf.text(), meta }
}

/** Stored (uncompressed) ZIP. CRC-32, local headers, central directory. */
export function zipStore(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder()
  const crcTable = (() => {
    const t = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let c = i
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      t[i] = c >>> 0
    }
    return t
  })()
  const crc32 = (buf: Uint8Array) => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const u16 = (n: number) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b }
  const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b }
  const concat = (chunks: Uint8Array[]) => {
    const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0))
    let o = 0
    for (const c of chunks) { out.set(c, o); o += c.length }
    return out
  }
  for (const file of files) {
    const name = enc.encode(file.name)
    const crc = crc32(file.data)
    const local = concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(crc), u32(file.data.length), u32(file.data.length), u16(name.length), u16(0), name, file.data,
    ])
    parts.push(local)
    central.push(concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(crc), u32(file.data.length), u32(file.data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name,
    ]))
    offset += local.length
  }
  const dir = concat(central)
  const end = concat([u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(dir.length), u32(offset), u16(0)])
  return concat([...parts, dir, end])
}

export function packCadZip(pkg: CadPackage): Blob {
  const enc = new TextEncoder()
  const files = [
    ...pkg.files.map((f) => ({ name: f.name, data: enc.encode(f.text) })),
    { name: 'metadata.json', data: enc.encode(JSON.stringify(pkg.metadata, null, 2)) },
  ]
  return new Blob([zipStore(files)], { type: 'application/zip' })
}

export function cadZipName(ids: string[]): string {
  return `cityhub-${ids.join('-')}-cad.zip`
}

export function buildPlaceDxfAsync(
  cooked: CityCooked,
  opts: { mode: VerticalMode; terrain: PlaceTerrain | null; exportedOn: string; includeContours: boolean },
): Promise<{ dxf: string; meta: CadPlaceMeta }> {
  if (typeof Worker === 'undefined') return Promise.resolve(buildPlaceDxf(cooked, opts))
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./cad-worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ dxf: string; meta: CadPlaceMeta }>) => { worker.terminate(); resolve(event.data) }
    worker.onerror = (err) => { worker.terminate(); reject(err) }
    worker.postMessage({ cooked, ...opts })
  })
}
