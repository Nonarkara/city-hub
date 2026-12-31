/**
 * Terrain contours from Mapzen / AWS Terrain Tiles (Terrarium PNGs).
 *
 * Pure decoding, resampling and marching squares. A missing sample stays
 * missing: it is never treated as elevation 0, and a contour never crosses a
 * gap. Zero and negative elevations are valid.
 *
 * This mosaic is coarse global elevation, not a survey and not LiDAR.
 */

export const TERRAIN_ZOOM = 14
export const TERRAIN_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
export const CONTOUR_STEPS = [1, 2, 5, 10, 20, 50] as const
export const TERRAIN_LABEL = 'elevation data, not a survey'

const M_PER_DEG = 111_320
const TILE = 256

export type Elev = number | null

export interface TerrainGrid {
  width: number
  height: number
  /** West, south, east, north of the sample window, degrees. */
  west: number
  south: number
  east: number
  north: number
  /** Row-major, north-west first. Null where a tile or sample is missing. */
  elevations: Elev[]
}

export interface ContourLine {
  elevation: number
  index: boolean
  coordinates: Array<[number, number]>
}

export interface ContourResult {
  interval: number
  lines: ContourLine[]
  coverage: number
  min: number | null
  max: number | null
  partial: boolean
  empty: 'none' | 'flat' | 'missing'
}

export interface TerrainSource {
  id: string
  name: string
  url: string
  nativeResolutionM: number | null
  licence: string
  attribution: string
  redistributable: boolean
}

/** Terrarium: R * 256 + G + B / 256 − 32768. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768
}

export function decodeTerrariumPixels(data: ArrayLike<number>, width: number, height: number): Elev[] {
  const out: Elev[] = new Array(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2]
    const z = decodeTerrarium(r, g, b)
    out[i] = Number.isFinite(z) ? z : null
  }
  return out
}

export function lngLatToTile(lng: number, lat: number, z = TERRAIN_ZOOM): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z
  const x = ((lng + 180) / 360) * n
  const latR = (lat * Math.PI) / 180
  const y = ((1 - Math.asinh(Math.tan(latR)) / Math.PI) / 2) * n
  return { x: Math.floor(x), y: Math.floor(y), px: (x - Math.floor(x)) * TILE, py: (y - Math.floor(y)) * TILE }
}

export function tilePixelLngLat(tx: number, ty: number, px: number, py: number, z = TERRAIN_ZOOM): [number, number] {
  const n = 2 ** z
  const lng = ((tx + px / TILE) / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + py / TILE)) / n))) * 180) / Math.PI
  return [lng, lat]
}

export function tilesCovering(west: number, south: number, east: number, north: number, z = TERRAIN_ZOOM): Array<[number, number]> {
  const a = lngLatToTile(west, north, z), b = lngLatToTile(east, south, z)
  const tiles: Array<[number, number]> = []
  for (let x = a.x; x <= b.x; x++) for (let y = a.y; y <= b.y; y++) tiles.push([x, y])
  return tiles
}

/** Mosaic decoded tiles into one grid. Missing tiles leave nulls. */
export function mosaicTiles(
  tiles: Map<string, { elevations: Elev[]; width: number; height: number }>,
  west: number, south: number, east: number, north: number, z = TERRAIN_ZOOM,
): TerrainGrid {
  const nw = lngLatToTile(west, north, z), se = lngLatToTile(east, south, z)
  const x0 = nw.x, y0 = nw.y, x1 = se.x, y1 = se.y
  const width = (x1 - x0 + 1) * TILE
  const height = (y1 - y0 + 1) * TILE
  const elevations: Elev[] = new Array(width * height).fill(null)
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const tile = tiles.get(`${tx}/${ty}`)
    if (!tile) continue
    for (let py = 0; py < TILE; py++) for (let px = 0; px < TILE; px++) {
      const v = tile.elevations[py * tile.width + px]
      elevations[(ty - y0) * TILE * width + (tx - x0) * TILE + py * width + px] = v ?? null
    }
  }
  const [mw, mn] = tilePixelLngLat(x0, y0, 0, 0, z)
  const [me, ms] = tilePixelLngLat(x1, y1, TILE, TILE, z)
  return { width, height, west: mw, south: ms, east: me, north: mn, elevations }
}

export function sampleGrid(grid: TerrainGrid, lng: number, lat: number): Elev {
  if (lng < grid.west || lng > grid.east || lat < grid.south || lat > grid.north) return null
  const fx = ((lng - grid.west) / (grid.east - grid.west)) * (grid.width - 1)
  const fy = ((grid.north - lat) / (grid.north - grid.south)) * (grid.height - 1)
  const x0 = Math.floor(fx), y0 = Math.floor(fy)
  const x1 = Math.min(grid.width - 1, x0 + 1), y1 = Math.min(grid.height - 1, y0 + 1)
  const v00 = grid.elevations[y0 * grid.width + x0]
  const v10 = grid.elevations[y0 * grid.width + x1]
  const v01 = grid.elevations[y1 * grid.width + x0]
  const v11 = grid.elevations[y1 * grid.width + x1]
  if (v00 == null || v10 == null || v01 == null || v11 == null) return v00 ?? v10 ?? v01 ?? v11 ?? null
  const tx = fx - x0, ty = fy - y0
  return v00 * (1 - tx) * (1 - ty) + v10 * tx * (1 - ty) + v01 * (1 - tx) * ty + v11 * tx * ty
}

export function coverageOf(grid: TerrainGrid, west: number, south: number, east: number, north: number): number {
  let seen = 0, ok = 0
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) {
    const lng = grid.west + ((x + 0.5) / grid.width) * (grid.east - grid.west)
    const lat = grid.north - ((y + 0.5) / grid.height) * (grid.north - grid.south)
    if (lng < west || lng > east || lat < south || lat > north) continue
    seen++
    if (grid.elevations[y * grid.width + x] != null) ok++
  }
  return seen ? ok / seen : 0
}

export function rangeOf(grid: TerrainGrid, west: number, south: number, east: number, north: number): { min: number | null; max: number | null; coverage: number } {
  let min = Infinity, max = -Infinity, seen = 0, ok = 0
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) {
    const lng = grid.west + ((x + 0.5) / grid.width) * (grid.east - grid.west)
    const lat = grid.north - ((y + 0.5) / grid.height) * (grid.north - grid.south)
    if (lng < west || lng > east || lat < south || lat > north) continue
    seen++
    const v = grid.elevations[y * grid.width + x]
    if (v == null || !Number.isFinite(v)) continue
    ok++
    if (v < min) min = v
    if (v > max) max = v
  }
  return { min: ok ? min : null, max: ok ? max : null, coverage: seen ? ok / seen : 0 }
}

/** Smallest step from 1, 2, 5, 10, 20, 50 m that keeps about 20 levels or fewer. */
export function chooseInterval(min: number, max: number): number {
  const span = Math.max(0, max - min)
  for (const step of CONTOUR_STEPS) if (span / step <= 20) return step
  return 50
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function cellPoint(grid: TerrainGrid, x: number, y: number): [number, number] {
  const lng = grid.west + (x / (grid.width - 1)) * (grid.east - grid.west)
  const lat = grid.north - (y / (grid.height - 1)) * (grid.north - grid.south)
  return [lng, lat]
}

function interp(grid: TerrainGrid, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, level: number): [number, number] {
  const t = z1 === z0 ? 0.5 : (level - z0) / (z1 - z0)
  const [lng0, lat0] = cellPoint(grid, x0, y0)
  const [lng1, lat1] = cellPoint(grid, x1, y1)
  return [lerp(lng0, lng1, t), lerp(lat0, lat1, t)]
}

/** Marching squares. A cell with any missing corner is skipped. */
export function marchingSquares(grid: TerrainGrid, level: number): Array<Array<[number, number]>> {
  const segs: Array<[[number, number], [number, number]]> = []
  const at = (x: number, y: number) => grid.elevations[y * grid.width + x]
  for (let y = 0; y < grid.height - 1; y++) for (let x = 0; x < grid.width - 1; x++) {
    const z00 = at(x, y), z10 = at(x + 1, y), z01 = at(x, y + 1), z11 = at(x + 1, y + 1)
    if (z00 == null || z10 == null || z01 == null || z11 == null) continue
    const b00 = z00 >= level ? 1 : 0, b10 = z10 >= level ? 2 : 0, b11 = z11 >= level ? 4 : 0, b01 = z01 >= level ? 8 : 0
    const idx = b00 | b10 | b11 | b01
    if (idx === 0 || idx === 15) continue
    const top = () => interp(grid, x, y, x + 1, y, z00, z10, level)
    const right = () => interp(grid, x + 1, y, x + 1, y + 1, z10, z11, level)
    const bottom = () => interp(grid, x, y + 1, x + 1, y + 1, z01, z11, level)
    const left = () => interp(grid, x, y, x, y + 1, z00, z01, level)
    const pair = (a: [number, number], b: [number, number]) => segs.push([a, b])
    switch (idx) {
      case 1: case 14: pair(left(), top()); break
      case 2: case 13: pair(top(), right()); break
      case 3: case 12: pair(left(), right()); break
      case 4: case 11: pair(right(), bottom()); break
      case 6: case 9: pair(top(), bottom()); break
      case 7: case 8: pair(left(), bottom()); break
      case 5: pair(left(), top()); pair(right(), bottom()); break
      case 10: pair(top(), right()); pair(left(), bottom()); break
    }
  }
  return stitch(segs)
}

function keyOf(p: [number, number]) {
  return `${p[0].toFixed(8)},${p[1].toFixed(8)}`
}

function stitch(segs: Array<[[number, number], [number, number]]>): Array<Array<[number, number]>> {
  const adj = new Map<string, Array<{ p: [number, number]; used: boolean; i: number }>>()
  segs.forEach((s, i) => {
    for (const [a, b] of [[s[0], s[1]], [s[1], s[0]]] as const) {
      const k = keyOf(a)
      const list = adj.get(k) ?? []
      list.push({ p: b, used: false, i })
      adj.set(k, list)
    }
  })
  const used = new Uint8Array(segs.length)
  const lines: Array<Array<[number, number]>> = []
  segs.forEach((s, i) => {
    if (used[i]) return
    used[i] = 1
    const line: Array<[number, number]> = [s[0], s[1]]
    const grow = (forward: boolean) => {
      for (;;) {
        const tip = forward ? line[line.length - 1] : line[0]
        const next = (adj.get(keyOf(tip)) ?? []).find((n) => !used[n.i])
        if (!next) break
        used[next.i] = 1
        if (forward) line.push(next.p)
        else line.unshift(next.p)
      }
    }
    grow(true)
    grow(false)
    if (line.length >= 2) lines.push(line)
  })
  return lines
}

function clipSeg(a: [number, number], b: [number, number], west: number, south: number, east: number, north: number): [[number, number], [number, number]] | null {
  let [x0, y0] = a, [x1, y1] = b
  const code = (x: number, y: number) => (x < west ? 1 : 0) | (x > east ? 2 : 0) | (y < south ? 4 : 0) | (y > north ? 8 : 0)
  for (let n = 0; n < 8; n++) {
    const c0 = code(x0, y0), c1 = code(x1, y1)
    if (!(c0 | c1)) return [[x0, y0], [x1, y1]]
    if (c0 & c1) return null
    const c = c0 || c1
    let x = 0, y = 0
    if (c & 8) { x = x0 + ((x1 - x0) * (north - y0)) / (y1 - y0); y = north }
    else if (c & 4) { x = x0 + ((x1 - x0) * (south - y0)) / (y1 - y0); y = south }
    else if (c & 2) { y = y0 + ((y1 - y0) * (east - x0)) / (x1 - x0); x = east }
    else { y = y0 + ((y1 - y0) * (west - x0)) / (x1 - x0); x = west }
    if (c === c0) { x0 = x; y0 = y } else { x1 = x; y1 = y }
  }
  return null
}

export function clipLine(line: Array<[number, number]>, west: number, south: number, east: number, north: number): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = []
  let cur: Array<[number, number]> = []
  for (let i = 0; i < line.length - 1; i++) {
    const hit = clipSeg(line[i], line[i + 1], west, south, east, north)
    if (!hit) { if (cur.length >= 2) out.push(cur); cur = []; continue }
    if (!cur.length) cur.push(hit[0])
    else if (cur[cur.length - 1][0] !== hit[0][0] || cur[cur.length - 1][1] !== hit[0][1]) {
      if (cur.length >= 2) out.push(cur)
      cur = [hit[0]]
    }
    cur.push(hit[1])
  }
  if (cur.length >= 2) out.push(cur)
  return out
}

export function contoursForSquare(grid: TerrainGrid, west: number, south: number, east: number, north: number): ContourResult {
  const { min, max, coverage } = rangeOf(grid, west, south, east, north)
  if (coverage === 0 || min == null || max == null) {
    return { interval: 10, lines: [], coverage, min, max, partial: coverage < 1, empty: 'missing' }
  }
  const interval = chooseInterval(min, max)
  const start = Math.ceil(min / interval) * interval
  const lines: ContourLine[] = []
  for (let z = start; z <= max + 1e-9; z += interval) {
    const elevation = Number(z.toFixed(6))
    const index = Math.round(elevation / interval) % 5 === 0
    for (const raw of marchingSquares(grid, elevation)) {
      for (const clipped of clipLine(raw, west, south, east, north)) {
        if (clipped.length >= 2) lines.push({ elevation, index, coordinates: clipped })
      }
    }
  }
  const flat = max - min < interval && lines.length === 0
  return {
    interval,
    lines,
    coverage,
    min,
    max,
    partial: coverage < 0.999,
    empty: lines.length ? 'none' : flat || max - min < 1e-6 ? 'flat' : 'none',
  }
}

export function contoursToGeoJSON(result: ContourResult): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: result.lines.map((line) => ({
      type: 'Feature',
      properties: { elevation: line.elevation, index: line.index },
      geometry: { type: 'LineString', coordinates: line.coordinates },
    })),
  }
}

export function localMetres([lng, lat]: [number, number], centre: [number, number]): [number, number] {
  const cos = Math.cos((centre[1] * Math.PI) / 180)
  return [(lng - centre[0]) * M_PER_DEG * cos, (lat - centre[1]) * M_PER_DEG]
}

export function fromLocal(x: number, y: number, centre: [number, number]): [number, number] {
  const cos = Math.cos((centre[1] * Math.PI) / 180)
  return [centre[0] + x / (M_PER_DEG * cos), centre[1] + y / M_PER_DEG]
}

/** Known Mapzen / Terrain Tiles sources and whether their terms allow redistribution. */
export const TERRAIN_SOURCES: Record<string, TerrainSource> = {
  srtm: { id: 'srtm', name: 'SRTM', url: 'https://lta.cr.usgs.gov/SRTM', nativeResolutionM: 30, licence: 'Public domain (USGS)', attribution: 'SRTM data courtesy of the U.S. Geological Survey', redistributable: true },
  gmted: { id: 'gmted', name: 'GMTED2010', url: 'https://lta.cr.usgs.gov/GMTED2010', nativeResolutionM: 250, licence: 'Public domain (USGS)', attribution: 'GMTED2010 data courtesy of the U.S. Geological Survey', redistributable: true },
  ned: { id: 'ned', name: 'USGS 3DEP', url: 'https://www.usgs.gov/3d-elevation-program', nativeResolutionM: 10, licence: 'Public domain (USGS)', attribution: '3DEP data courtesy of the U.S. Geological Survey', redistributable: true },
  '3dep': { id: '3dep', name: 'USGS 3DEP', url: 'https://www.usgs.gov/3d-elevation-program', nativeResolutionM: 10, licence: 'Public domain (USGS)', attribution: '3DEP data courtesy of the U.S. Geological Survey', redistributable: true },
  eudem: { id: 'eudem', name: 'EU-DEM', url: 'https://www.eea.europa.eu/data-and-maps/data/eu-dem', nativeResolutionM: 30, licence: 'Copernicus / EU-DEM, attribution required', attribution: 'Produced using Copernicus data and information funded by the European Union - EU-DEM layers', redistributable: true },
  etopo: { id: 'etopo', name: 'ETOPO1', url: 'https://www.ngdc.noaa.gov/mgg/global/global.html', nativeResolutionM: 1800, licence: 'Public domain (NOAA)', attribution: 'ETOPO1 terrain data, U.S. National Oceanic and Atmospheric Administration', redistributable: true },
  etopo1: { id: 'etopo1', name: 'ETOPO1', url: 'https://www.ngdc.noaa.gov/mgg/global/global.html', nativeResolutionM: 1800, licence: 'Public domain (NOAA)', attribution: 'ETOPO1 terrain data, U.S. National Oceanic and Atmospheric Administration', redistributable: true },
  arcticdem: { id: 'arcticdem', name: 'ArcticDEM', url: 'https://www.pgc.umn.edu/data/arcticdem/', nativeResolutionM: 5, licence: 'Unlicensed public product', attribution: 'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736', redistributable: true },
  nrcan: { id: 'nrcan', name: 'CDEM', url: 'https://open.canada.ca/en/open-government-licence-canada', nativeResolutionM: 20, licence: 'Open Government Licence – Canada', attribution: 'Canada terrain data contains information licensed under the Open Government Licence – Canada', redistributable: true },
  cdem: { id: 'cdem', name: 'CDEM', url: 'https://open.canada.ca/en/open-government-licence-canada', nativeResolutionM: 20, licence: 'Open Government Licence – Canada', attribution: 'Canada terrain data contains information licensed under the Open Government Licence – Canada', redistributable: true },
  ga: { id: 'ga', name: 'Geoscience Australia DEM', url: 'https://www.ga.gov.au/', nativeResolutionM: 5, licence: 'CC BY 4.0', attribution: 'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017', redistributable: true },
  linz: { id: 'linz', name: 'LINZ DEM', url: 'https://data.linz.govt.nz/', nativeResolutionM: 8, licence: 'CC BY 3.0 NZ', attribution: 'Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)', redistributable: true },
  kartverket: { id: 'kartverket', name: 'Kartverket DTM', url: 'https://www.kartverket.no/', nativeResolutionM: 10, licence: 'CC BY 4.0', attribution: '© Kartverket', redistributable: true },
  inegi: { id: 'inegi', name: 'INEGI continental relief', url: 'https://www.inegi.org.mx/', nativeResolutionM: 15, licence: 'INEGI free use', attribution: 'Mexico terrain data source: INEGI, Continental relief, 2016', redistributable: true },
  uk: { id: 'uk', name: 'Environment Agency LIDAR', url: 'https://environment.data.gov.uk/', nativeResolutionM: 2, licence: 'Open Government Licence v3', attribution: '© Environment Agency copyright and/or database right 2015. All rights reserved.', redistributable: true },
  at: { id: 'at', name: 'DGM Österreich', url: 'https://www.data.gv.at/', nativeResolutionM: 10, licence: 'CC BY 3.0 AT', attribution: '© offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich', redistributable: true },
}

export function sourcesFromHeader(header: string | null | undefined): { sources: TerrainSource[]; unknown: string[]; redistributable: boolean } {
  const ids = [...new Set((header ?? '').split(',').map((s) => s.trim().split('/')[0].toLowerCase()).filter(Boolean))]
  const sources: TerrainSource[] = []
  const unknown: string[] = []
  for (const id of ids) {
    const known = TERRAIN_SOURCES[id] ?? TERRAIN_SOURCES[id.replace(/[^a-z0-9]/g, '')]
    if (known) sources.push(known)
    else unknown.push(id)
  }
  return { sources, unknown, redistributable: unknown.length === 0 && sources.every((s) => s.redistributable) && sources.length > 0 }
}

export function nativeResolutionOf(sources: TerrainSource[]): number | null {
  const land = sources.filter((s) => s.id !== 'etopo' && s.id !== 'etopo1')
  const known = (land.length ? land : sources).map((s) => s.nativeResolutionM).filter((n): n is number => n != null)
  return known.length ? Math.min(...known) : null
}

/** Keep samples that fall in the square, plus a one-cell margin. */
export function cropGrid(grid: TerrainGrid, west: number, south: number, east: number, north: number): TerrainGrid {
  const dx = (grid.east - grid.west) / Math.max(1, grid.width - 1)
  const dy = (grid.north - grid.south) / Math.max(1, grid.height - 1)
  let x0 = grid.width, x1 = 0, y0 = grid.height, y1 = 0
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) {
    const lng = grid.west + x * dx, lat = grid.north - y * dy
    if (lng < west - dx || lng > east + dx || lat < south - dy || lat > north + dy) continue
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (x1 < x0 || y1 < y0) return grid
  const width = x1 - x0 + 1, height = y1 - y0 + 1
  const elevations: Elev[] = []
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const v = grid.elevations[y * grid.width + x]
    elevations.push(v == null ? null : Math.round(v * 100) / 100)
  }
  return {
    width, height,
    west: grid.west + x0 * dx, east: grid.west + x1 * dx,
    north: grid.north - y0 * dy, south: grid.north - y1 * dy,
    elevations,
  }
}

export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
