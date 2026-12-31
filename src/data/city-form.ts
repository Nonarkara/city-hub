/**
 * City form: the same square of ground in any city, measured the same way.
 *
 * Two open sources cover the whole world:
 *   buildings   Overture Maps (OpenStreetMap plus machine-traced outlines)
 *   land cover  ESA WorldCover 2021, from satellite, 10 m squares
 *
 * Mapped parks are not used for green: they measure how thoroughly volunteers
 * have drawn a city. Central Yala has six of them and thousands of trees.
 *
 * Conservation law: the picture is the figure.
 *   built share = ground under a shape drawn black / area of the window
 *   green + other land + water + unread = 100% of the window
 *
 * Outlines overlap (a podium and its tower, one house drawn by two people), so
 * their areas do not add up to the ground they cover: Singapore came to 35.7%
 * that way and is 33.3%. The share is therefore read off a filled 2 m grid.
 */
import type { VectorTileLayer } from '@mapbox/vector-tile'
import type { CityConfig } from '../config/cities'
import { cachedFetch, invalidateCache } from '../lib/cached-fetch'
import { persistentCachedFetch } from '../lib/persistent-cache'
import type { BuildingCoverage, HeightSource } from '../lib/city-3d'
import { timeoutSignal } from '../lib/request-timeout'
import { prepared } from './prepared'

/** Side of the measured square, centred on the city centre. */
export const FORM_WINDOW_M = 2000
/** The square this place is measured in: 2 km for a city, less for a dwelling cluster. */
export const sideOf = (city: Pick<CityConfig, 'side'>) => city.side ?? FORM_WINDOW_M
/** Places measured in the usual square keep the keys they always had. */
export const sideKey = (city: Pick<CityConfig, 'side'>) => (sideOf(city) === FORM_WINDOW_M ? '' : `/${city.side}`)
/** Green this far outside still counts for a building near the edge. */
const REACH_M = 300
const PIXEL_M = 10
/** Cells across the window when the drawn shapes are filled in: 2 m each in a 2 km
 *  square, half a metre in one of 500 m, where a lane may be 2 m wide. */
export const GRID = FORM_WINDOW_M / 2
export const METRES_PER_FLOOR = 3
/** Half a hectare, in 10 m pixels. */
const PATCH_PIXELS = 50
export const TILE_ZOOM = 14
const M_PER_DEG = 111_320
const DAY = 86_400_000

type Point = { x: number; y: number }
type Rect = { x0: number; y0: number; x1: number; y1: number }

/** A square of `side` metres around a point, in degrees. */
export function squareAround([lng, lat]: [number, number], side: number) {
  const dy = side / 2 / M_PER_DEG
  const dx = dy / Math.cos((lat * Math.PI) / 180)
  return { west: lng - dx, south: lat - dy, east: lng + dx, north: lat + dy }
}

/** Cut a ring to a rectangle. Pieces of one building in neighbouring tiles then
 *  meet exactly, so nothing is counted twice. */
export function clipRing(ring: Point[], r: Rect): Point[] {
  const sides: Array<[(p: Point) => boolean, (a: Point, b: Point) => Point]> = [
    [(p) => p.x >= r.x0, (a, b) => ({ x: r.x0, y: a.y + ((b.y - a.y) * (r.x0 - a.x)) / (b.x - a.x) })],
    [(p) => p.x <= r.x1, (a, b) => ({ x: r.x1, y: a.y + ((b.y - a.y) * (r.x1 - a.x)) / (b.x - a.x) })],
    [(p) => p.y >= r.y0, (a, b) => ({ y: r.y0, x: a.x + ((b.x - a.x) * (r.y0 - a.y)) / (b.y - a.y) })],
    [(p) => p.y <= r.y1, (a, b) => ({ y: r.y1, x: a.x + ((b.x - a.x) * (r.y1 - a.y)) / (b.y - a.y) })],
  ]
  let out = ring
  for (const [inside, cross] of sides) {
    const from = out
    out = []
    from.forEach((p, i) => {
      const prev = from[(i + from.length - 1) % from.length]
      if (inside(p) !== inside(prev)) out.push(cross(prev, p))
      if (inside(p)) out.push(p)
    })
  }
  return out
}

const signedArea = (ring: Point[]) => ring.reduce((sum, p, i) => {
  const q = ring[(i + 1) % ring.length]
  return sum + p.x * q.y - q.x * p.y
}, 0) / 2

/** Fill rings (holes included) into a square grid: `mark` gets each run of cells
 *  whose centres are inside. A cell filled twice is still one cell. */
export function fillRings(rings: Point[][], mark: (from: number, to: number) => void) {
  const ys = rings.flatMap((ring) => ring.map((p) => p.y))
  const lo = ys.reduce((a, b) => Math.min(a, b)), hi = ys.reduce((a, b) => Math.max(a, b))
  for (let row = Math.max(0, Math.floor(lo)); row < Math.min(GRID, Math.ceil(hi)); row++) {
    const y = row + 0.5
    const xs = rings.flatMap((ring) => ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length]
      return (a.y <= y) !== (b.y <= y) ? [a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)] : []
    })).sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) mark(row * GRID + Math.min(GRID, Math.max(0, Math.round(xs[i]))), row * GRID + Math.max(0, Math.min(GRID, Math.round(xs[i + 1]))))
  }
}

/** One building, or part of one, as a tile holds it. Rings in tile units. */
export interface RawShape { props: Record<string, unknown>; rings: Point[][]; part: boolean }
export interface RawTile { x: number; y: number; extent: number; shapes: RawShape[] }

export interface FormBuildings {
  /** What figure-ground draws. */
  footprints: GeoJSON.FeatureCollection
  /** What 3D draws: `h` only where somebody recorded or estimated it. */
  solids: GeoJSON.FeatureCollection
  builtPct: number
  count: number
  perKm2: number
  /** Footprint of the middle building, m². Buildings cut by the edge are left out. */
  medianM2: number | null
  /** Share of outlines a machine traced from satellite images. */
  tracedPct: number
  centres: Array<[number, number]>
  coverage: BuildingCoverage
}

const MACHINE = /Microsoft|Google/
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

function heightOf(p: Record<string, unknown>): { h?: number; src?: HeightSource; base?: number; by: string } {
  const geometryBy = String(p['@geometry_source'] ?? 'Overture Maps')
  const height = num(p.height), floors = num(p.num_floors)
  const base = num(p.min_height) ?? (num(p.min_floor) ?? 0) * METRES_PER_FLOOR
  if (height !== null) {
    const by = String(p['@height_source'] ?? geometryBy)
    return { h: height, src: MACHINE.test(by) ? 'estimated' : 'height', base, by }
  }
  if (floors !== null) return { h: floors * METRES_PER_FLOOR, src: 'floors', base, by: geometryBy }
  return { by: geometryBy }
}

export function measureBuildings(tiles: RawTile[], centre: [number, number], release: string, side = FORM_WINDOW_M): FormBuildings {
  const win = squareAround(centre, side)
  const n = 2 ** TILE_ZOOM
  const toX = (lng: number) => ((lng + 180) / 360) * n
  const toY = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n
  const toLng = (x: number) => (x / n) * 360 - 180
  const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI
  const tileM = (40_075_016.686 * Math.cos((centre[1] * Math.PI) / 180)) / n

  const footprints: GeoJSON.Feature[] = []
  const whole = new Map<string, { area: number; cut: boolean; cx: number; cy: number; traced: boolean; height: ReturnType<typeof heightOf> }>()
  const solids: Array<{ id: string; parent?: string; feature: GeoJSON.Feature }> = []
  const modelled = new Set<string>()
  const filled = new Uint8Array(GRID * GRID)
  const left = toX(win.west), top = toY(win.north), cells = GRID / (toX(win.east) - left)

  for (const tile of tiles) {
    const e = tile.extent
    const own: Rect = { x0: 0, y0: 0, x1: e, y1: e }
    const view: Rect = {
      x0: Math.max(0, (toX(win.west) - tile.x) * e), x1: Math.min(e, (toX(win.east) - tile.x) * e),
      y0: Math.max(0, (toY(win.north) - tile.y) * e), y1: Math.min(e, (toY(win.south) - tile.y) * e),
    }
    if (view.x0 >= view.x1 || view.y0 >= view.y1) continue
    const m2 = (tileM / e) ** 2
    for (const { props, rings, part } of tile.shapes) {
      if (props.is_underground === true) continue
      const cut = rings.map((ring) => clipRing(ring, view)).filter((ring) => ring.length > 2)
      if (!cut.length) continue
      // Tile rule: outer rings turn one way, holes the other. Group each outer
      // ring with the holes that follow it.
      const polygons: Point[][][] = []
      for (const ring of cut) (signedArea(ring) > 0 || !polygons.length ? polygons[polygons.push([]) - 1] : polygons[polygons.length - 1]).push(ring)
      const geometry: GeoJSON.MultiPolygon = {
        type: 'MultiPolygon',
        coordinates: polygons.map((poly) => poly.map((ring) => [...ring, ring[0]].map((p) => [toLng(tile.x + p.x / e), toLat(tile.y + p.y / e)]))),
      }
      const id = String(props.id)
      const height = heightOf(props)
      if (part) {
        if (height.h === undefined) continue
        const parent = String(props.building_id)
        modelled.add(parent)
        solids.push({ id, parent, feature: { type: 'Feature', geometry, properties: height } })
        continue
      }
      const area = cut.reduce((sum, ring) => sum + signedArea(ring), 0) * m2
      const full = rings.reduce((sum, ring) => sum + signedArea(clipRing(ring, own)), 0) * m2
      fillRings(cut.map((ring) => ring.map((p) => ({ x: (tile.x + p.x / e - left) * cells, y: (tile.y + p.y / e - top) * cells }))), (from, to) => filled.fill(1, from, to))
      footprints.push({ type: 'Feature', geometry, properties: height.h === undefined ? {} : { h: height.h, src: height.src ?? null, by: height.by } })
      solids.push({ id, feature: { type: 'Feature', geometry, properties: { ...height, name: props['@name'] } } })
      const c = cut[0].reduce((s, p) => ({ x: s.x + p.x / cut[0].length, y: s.y + p.y / cut[0].length }), { x: 0, y: 0 })
      const seen = whole.get(id)
      if (seen) { seen.area += area; seen.cut ||= full - area > 0.5 }
      else whole.set(id, { area, cut: full - area > 0.5, cx: toLng(tile.x + c.x / e), cy: toLat(tile.y + c.y / e), traced: MACHINE.test(String(props['@geometry_source'])), height })
    }
  }

  const all = [...whole.values()]
  const areas = all.filter((b) => !b.cut).map((b) => b.area).sort((a, b) => a - b)
  const having = (src: HeightSource) => all.filter((b) => b.height.src === src).length
  return {
    footprints: { type: 'FeatureCollection', features: footprints },
    // A building modelled in parts is drawn from its parts, not twice.
    solids: { type: 'FeatureCollection', features: solids.filter((s) => s.parent || !modelled.has(s.id)).map((s) => s.feature) },
    builtPct: (filled.reduce((sum, cell) => sum + cell, 0) / filled.length) * 100,
    count: all.length,
    perKm2: all.length / (side / 1000) ** 2,
    medianM2: areas.length ? areas[Math.floor(areas.length / 2)] : null,
    tracedPct: all.length ? (all.filter((b) => b.traced).length / all.length) * 100 : 0,
    centres: all.map((b) => [b.cx, b.cy]),
    coverage: {
      total: all.length, height: having('height'), floors: having('floors'), satellite: 0, estimated: having('estimated'),
      unknown: all.filter((b) => b.height.h === undefined).length, osmDate: release,
    },
  }
}

/** The newest release still online. Overture deletes old ones after 60 days, so
 *  a release written into this file would stop working by itself. */
async function openOverture(theme: string) {
  const { PMTiles } = await import('pmtiles')
  const store = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com'
  // Asked of the store that holds the tiles. Overture's own catalogue is one more
  // server that can refuse: it answered 429 for hours on 24 Dec 2026.
  const res = await fetch(`${store}/?list-type=2&prefix=tiles/&delimiter=/`, { signal: timeoutSignal(45_000) })
  if (!res.ok) throw new Error(`Overture releases ${res.status}`)
  const releases = [...new Set((await res.text()).match(/\d{4}-\d{2}-\d{2}\.\d+/g) ?? [])].sort().reverse()
  for (const release of releases.slice(0, 2)) {
    const archive = new PMTiles(`${store}/tiles/${release}/${theme}.pmtiles`)
    // getHeader takes no signal, and a stalled line would leave "Reading…" up for good.
    const late = new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('timeout')), 45_000) })
    try { await Promise.race([archive.getHeader(), late]); return { archive, release: release.slice(0, 10) } } catch { /* listed before its tiles were up: use the one before */ }
  }
  throw new Error('No Overture release online')
}

export type TileLayers = Record<string, VectorTileLayer>

/** Every map tile the measured square touches, opened. `read` answers nothing
 *  where the source has no tile. */
export async function readSquare<T>(center: [number, number], read: (x: number, y: number) => Promise<ArrayBuffer | undefined>, each: (layers: TileLayers, x: number, y: number) => T, side = FORM_WINDOW_M): Promise<T[]> {
  const [{ VectorTile }, { PbfReader }] = await Promise.all([import('@mapbox/vector-tile'), import('pbf')])
  const win = squareAround(center, side)
  const n = 2 ** TILE_ZOOM
  const col = (lng: number) => Math.floor(((lng + 180) / 360) * n)
  const row = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)
  const wanted: Array<[number, number]> = []
  for (let x = col(win.west); x <= col(win.east); x++) for (let y = row(win.north); y <= row(win.south); y++) wanted.push([x, y])
  return Promise.all(wanted.map(async ([x, y]) => {
    const data = await read(x, y)
    return each(data ? new VectorTile(new PbfReader(new Uint8Array(data))).layers : {}, x, y)
  }))
}

/** At most `lanes` at a time, first come first served. A browser opens six lines to
 *  one server; without the queue a tile that was still waiting for a line, eight
 *  cities deep, had already used up its own time limit. */
export function queue(lanes: number) {
  const waiting: Array<() => void> = []
  let busy = 0
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy < lanes) busy++
    else await new Promise<void>((go) => { waiting.push(go) })
    try { return await work() } finally {
      const next = waiting.shift()
      if (next) next() // the lane is handed on, still busy
      else busy--
    }
  }
}
const overtureLine = queue(6)

/** The same, from one theme of the newest Overture release. */
export async function readOverture<T>(theme: string, center: [number, number], each: (layers: TileLayers, x: number, y: number) => T, side?: number): Promise<{ tiles: T[]; release: string }> {
  const key = `form/overture/${theme}`
  const open = () => cachedFetch(key, () => openOverture(theme), DAY)
  const { release } = await open()
  // One stalled tile would lose the whole city, so it gets a second try.
  const read = async (x: number, y: number, again = true): Promise<ArrayBuffer | undefined> => {
    const { archive } = await open()
    try { return (await overtureLine(() => archive.getZxy(TILE_ZOOM, x, y, timeoutSignal(45_000))))?.data } catch (err) {
      invalidateCache(key) // the archive remembers a failed read; the next try needs a new one
      if (again) return read(x, y, false)
      throw err
    }
  }
  const tiles = await readSquare(center, read, each, side)
  return { tiles, release }
}

/** The same, from OpenFreeMap's copy of OpenStreetMap: the tiles that carry the names. */
export async function readStreetMap<T>(center: [number, number], each: (layers: TileLayers, x: number, y: number) => T, side?: number): Promise<T[]> {
  const template = await cachedFetch('form/openfreemap', async () => {
    const res = await fetch('https://tiles.openfreemap.org/planet', { signal: timeoutSignal(15_000) })
    if (!res.ok) throw new Error(`OpenFreeMap ${res.status}`)
    return ((await res.json()) as { tiles: string[] }).tiles[0]
  }, DAY)
  return readSquare(center, async (x, y) => {
    const res = await fetch(template.replace('{z}', String(TILE_ZOOM)).replace('{x}', String(x)).replace('{y}', String(y)), { signal: timeoutSignal(30_000) })
    if (!res.ok) throw new Error(`OpenFreeMap ${res.status}`)
    return res.arrayBuffer()
  }, each, side)
}

/** A solid as its file holds it: most are the footprint again, so only its number is kept. */
type PackedSolid = GeoJSON.Feature | { at: number; properties: GeoJSON.GeoJsonProperties }
export type PackedBuildings = Omit<FormBuildings, 'solids'> & { solids: PackedSolid[] }

export function packBuildings(form: FormBuildings): PackedBuildings {
  const at = new Map(form.footprints.features.map((f, i) => [f.geometry, i]))
  return { ...form, solids: form.solids.features.map((f) => { const i = at.get(f.geometry); return i === undefined ? f : { at: i, properties: f.properties } }) }
}

export function unpackBuildings(packed: PackedBuildings): FormBuildings {
  const drawn = packed.footprints.features
  return { ...packed, solids: { type: 'FeatureCollection', features: packed.solids.map((s): GeoJSON.Feature => ('at' in s ? { type: 'Feature', geometry: drawn[s.at].geometry, properties: s.properties } : s)) } }
}

export function fetchFormBuildings(city: Pick<CityConfig, 'center' | 'side'>): Promise<FormBuildings> {
  const key = `form/buildings/v2/${city.center.join()}${sideKey(city)}`
  return persistentCachedFetch(key, () => prepared(key, async () => {
    const { tiles, release } = await readOverture('buildings', city.center, (layers, x, y): RawTile => {
      const shapes: RawShape[] = []
      for (const [name, part] of [['building', false], ['building_part', true]] as const) {
        const layer = layers[name]
        for (let i = 0; i < (layer?.length ?? 0); i++) {
          const f = layer.feature(i)
          if (f.type === 3) shapes.push({ props: f.properties, rings: f.loadGeometry().map((ring) => ring.slice(0, -1)), part })
        }
      }
      return { x, y, extent: layers.building?.extent ?? 4096, shapes }
    }, sideOf(city))
    const form = measureBuildings(tiles, city.center, release, sideOf(city))
    // An empty square in a city centre is a hole in the data, not a field.
    if (form.count === 0) throw new Error('No buildings in this square')
    return form
  }, unpackBuildings), DAY)
}

// ── Land cover ──────────────────────────────────────────────────────────────

export type Cover = 'tree' | 'low' | 'crop' | 'built' | 'bare' | 'water' | 'unread'
/** ESA's own legend colours, which is how the server answers. */
const LEGEND: Record<string, Cover> = {
  '0,100,0': 'tree', '0,207,117': 'tree', '255,187,34': 'low', '255,255,76': 'low', '0,150,160': 'low', '250,230,160': 'low',
  '240,150,255': 'crop', '250,0,0': 'built', '180,180,180': 'bare', '240,240,240': 'bare', '0,100,200': 'water',
}

export interface FormGreen {
  greenPct: number
  treePct: number
  waterPct: number
  cover: Cover[]
  /** Pixels across, the 300 m margin included. */
  size: number
  /** True where a green patch of half a hectare or more is within 300 m. */
  near: (lng: number, lat: number) => boolean
}

export function measureCover(rgba: Uint8ClampedArray, size: number, centre: [number, number]): FormGreen {
  const cover = Array.from({ length: size * size }, (_, i): Cover =>
    (rgba[i * 4 + 3] === 0 ? 'unread' : LEGEND[`${rgba[i * 4]},${rgba[i * 4 + 1]},${rgba[i * 4 + 2]}`] ?? 'unread'))
  return greenFrom(cover, size, centre)
}

const COVERS: Cover[] = ['tree', 'low', 'crop', 'built', 'bare', 'water', 'unread']
/** One figure a square, row by row: `near` is worked out again from it. */
export interface PackedGreen { size: number; centre: [number, number]; cover: string }
export const packGreen = ({ cover, size }: FormGreen, centre: [number, number]): PackedGreen => ({ size, centre, cover: cover.map((c) => COVERS.indexOf(c)).join('') })
export function unpackGreen({ cover, size, centre }: PackedGreen): FormGreen {
  if (cover.length !== size * size) throw new Error('Land cover: the prepared file is cut short')
  return greenFrom(Array.from(cover, (c) => COVERS[Number(c)] ?? 'unread'), size, centre)
}

function greenFrom(cover: Cover[], size: number, centre: [number, number]): FormGreen {
  const margin = Math.round(REACH_M / PIXEL_M)
  const inner = cover.filter((_, i) => {
    const x = i % size, y = Math.floor(i / size)
    return x >= margin && x < size - margin && y >= margin && y < size - margin
  })
  const share = (...kinds: Cover[]) => (inner.filter((c) => kinds.includes(c)).length / inner.length) * 100
  // The margin too: unread ground there would lower the 300 m figure in silence.
  if (cover.filter((c) => c === 'unread').length > cover.length / 100) throw new Error('Land cover: part of this square was not read')

  // Patches: green pixels that touch, side to side.
  const green = cover.map((c) => c === 'tree' || c === 'low')
  const large = new Uint8Array(size * size)
  const seen = new Uint8Array(size * size)
  for (let start = 0; start < green.length; start++) {
    if (!green[start] || seen[start]) continue
    const patch = [start]
    seen[start] = 1
    for (let k = 0; k < patch.length; k++) {
      const i = patch[k], x = i % size
      for (const j of [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size]) {
        if (j >= 0 && j < green.length && green[j] && !seen[j]) { seen[j] = 1; patch.push(j) }
      }
    }
    if (patch.length >= PATCH_PIXELS) for (const i of patch) large[i] = 1
  }
  // Running totals along each row, so "any green between here and there" is one subtraction.
  const run = new Int32Array((size + 1) * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) run[y * (size + 1) + x + 1] = run[y * (size + 1) + x] + large[y * size + x]
  const box = squareAround(centre, size * PIXEL_M)
  const near = (lng: number, lat: number) => {
    const px = Math.floor(((lng - box.west) / (box.east - box.west)) * size), py = Math.floor(((box.north - lat) / (box.north - box.south)) * size)
    for (let dy = -margin; dy <= margin; dy++) {
      const y = py + dy
      if (y < 0 || y >= size) continue
      const w = Math.floor(Math.sqrt(margin * margin - dy * dy))
      const a = Math.max(0, px - w), b = Math.min(size, px + w + 1)
      if (b > a && run[y * (size + 1) + b] > run[y * (size + 1) + a]) return true
    }
    return false
  }
  return { greenPct: share('tree', 'low'), treePct: share('tree'), waterPct: share('water'), cover, size, near }
}

/** WorldCover is cut into sheets of three degrees, named by their south-west
 *  corner. Warsaw sits across the edge of two. */
export function coverUrls(centre: [number, number], square = FORM_WINDOW_M): string[] {
  const side = square + 2 * REACH_M
  const { west, south, east, north } = squareAround(centre, side)
  const name = (v: number, pos: string, neg: string, width: number) => {
    const corner = Math.floor(v / 3) * 3
    return `${corner < 0 ? neg : pos}${String(Math.abs(corner)).padStart(width, '0')}`
  }
  const px = side / PIXEL_M
  const sheets = new Set([south, north].flatMap((lat) => [west, east].map((lng) => name(lat, 'N', 'S', 2) + name(lng, 'E', 'W', 3))))
  return [...sheets].map((sheet) => `https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/${west},${south},${east},${north}/${px}x${px}.png`
    + `?collection=esa-worldcover&item=ESA_WorldCover_10m_2021_v200_${sheet}&assets=map&colormap_name=esa-worldcover&resampling=nearest`)
}

export function fetchFormGreen(city: Pick<CityConfig, 'center' | 'side'>): Promise<FormGreen> {
  const key = `form/green/v1/${city.center.join()}${sideKey(city)}`
  return cachedFetch(key, () => prepared(key, async () => {
    const size = (sideOf(city) + 2 * REACH_M) / PIXEL_M
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    // Each sheet is clear where it has no ground, so they stack into one. A
    // sheet that fails leaves its part clear, and measureCover refuses that.
    const sheets = await Promise.allSettled(coverUrls(city.center, sideOf(city)).map(async (url) => {
      const res = await fetch(url, { signal: timeoutSignal(30_000) })
      if (!res.ok) throw new Error(`Land cover ${res.status}`)
      return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' })
    }))
    for (const sheet of sheets) if (sheet.status === 'fulfilled') ctx.drawImage(sheet.value, 0, 0)
    return measureCover(ctx.getImageData(0, 0, size, size).data, size, city.center)
  }, unpackGreen), DAY)
}
