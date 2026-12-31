/**
 * Load terrain for one measured square. Prepared files first; live tiles when
 * the place was typed or the file is missing. Nothing here runs on first paint.
 */
import type { CityConfig } from '../config/cities'
import { sideKey, sideOf, squareAround } from '../data/city-form'
import { prepared } from '../data/prepared'
import { persistentCachedFetch } from './persistent-cache'
import { timeoutSignal } from './request-timeout'
import {
  TERRAIN_ZOOM, contoursForSquare, cropGrid, decodeTerrariumPixels, mosaicTiles, nativeResolutionOf,
  sourcesFromHeader, TERRAIN_LABEL, type ContourResult, type Elev, type TerrainGrid, type TerrainSource,
} from './terrain-contours'

const DAY = 86_400_000
const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

export interface PackedTerrain {
  centre: [number, number]
  side: number
  zoom: number
  nativeResolutionM: number | null
  tilePixelM: number
  west: number
  south: number
  east: number
  north: number
  width: number
  height: number
  elevations: Elev[]
  coverage: number
  sources: TerrainSource[]
  attribution: string
  acquired: string | null
  label: string
  unavailable?: string
}

export interface PlaceTerrain {
  grid: TerrainGrid
  packed: PackedTerrain
  contours: ContourResult
  complete: boolean
}

async function decodePng(buf: ArrayBuffer): Promise<Elev[]> {
  const blob = new Blob([buf], { type: 'image/png' })
  const bmp = await createImageBitmap(blob)
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height })
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ctx.drawImage(bmp, 0, 0)
  const pix = ctx.getImageData(0, 0, bmp.width, bmp.height)
  bmp.close()
  return decodeTerrariumPixels(pix.data, pix.width, pix.height)
}

async function fetchTile(x: number, y: number): Promise<{ elevations: Elev[]; sources: string | null } | null> {
  try {
    const res = await fetch(TILE_URL(TERRAIN_ZOOM, x, y), { signal: timeoutSignal(20_000) })
    if (!res.ok) return null
    const sources = res.headers.get('x-amz-meta-x-imagery-sources')
    const elevations = await decodePng(await res.arrayBuffer())
    return { elevations, sources }
  } catch {
    return null
  }
}

export async function measureTerrain(city: Pick<CityConfig, 'center' | 'side'>): Promise<PackedTerrain> {
  const side = sideOf(city)
  const win = squareAround(city.center, side)
  const { tilesCovering } = await import('./terrain-contours')
  const wanted = tilesCovering(win.west, win.south, win.east, win.north)
  const decoded = new Map<string, { elevations: Elev[]; width: number; height: number }>()
  const headers: string[] = []
  await Promise.all(wanted.map(async ([x, y]) => {
    const tile = await fetchTile(x, y)
    if (!tile) return
    decoded.set(`${x}/${y}`, { elevations: tile.elevations, width: 256, height: 256 })
    if (tile.sources) headers.push(tile.sources)
  }))
  const grid = cropGrid(mosaicTiles(decoded, win.west, win.south, win.east, win.north), win.west, win.south, win.east, win.north)
  const contours = contoursForSquare(grid, win.west, win.south, win.east, win.north)
  const parsed = sourcesFromHeader(headers.join(','))
  const lat = city.center[1]
  const tilePixelM = (Math.cos((lat * Math.PI) / 180) * 2 * Math.PI * 6378137) / (256 * 2 ** TERRAIN_ZOOM)
  const unavailable = !parsed.redistributable
    ? parsed.unknown.length ? `Terrain source terms could not be established (${parsed.unknown.join(', ')}).` : 'Terrain tiles did not name a source.'
    : contours.coverage === 0 ? 'Terrain data missing' : undefined
  return {
    centre: city.center,
    side,
    zoom: TERRAIN_ZOOM,
    nativeResolutionM: nativeResolutionOf(parsed.sources),
    tilePixelM,
    west: grid.west, south: grid.south, east: grid.east, north: grid.north,
    width: grid.width, height: grid.height, elevations: grid.elevations,
    coverage: contours.coverage,
    sources: parsed.sources,
    attribution: parsed.sources.map((s) => s.attribution).join('; ') || 'Mapzen / AWS Terrain Tiles',
    acquired: '2016–2017',
    label: TERRAIN_LABEL,
    ...(unavailable ? { unavailable } : {}),
  }
}

export function unpackTerrain(body: PackedTerrain): PlaceTerrain {
  const grid: TerrainGrid = {
    width: body.width, height: body.height, west: body.west, south: body.south, east: body.east, north: body.north, elevations: body.elevations,
  }
  const win = squareAround(body.centre, body.side)
  const contours = contoursForSquare(grid, win.west, win.south, win.east, win.north)
  return { grid, packed: body, contours, complete: contours.coverage >= 0.999 && !body.unavailable }
}

export function terrainKey(city: Pick<CityConfig, 'center' | 'side'>): string {
  return `form/terrain/v1/${city.center.join()}${sideKey(city)}`
}

export function fetchPlaceTerrain(city: Pick<CityConfig, 'id' | 'center' | 'side'>): Promise<PlaceTerrain> {
  const key = terrainKey(city)
  return persistentCachedFetch(key, () => prepared<PlaceTerrain, PackedTerrain>(key, async () => {
    const body = await measureTerrain(city)
    if (body.unavailable && body.coverage === 0) throw new Error(body.unavailable)
    return unpackTerrain(body)
  }, unpackTerrain), DAY)
}

export async function peekPreparedTerrain(city: Pick<CityConfig, 'center' | 'side'>): Promise<PlaceTerrain | null> {
  try { return await fetchPlaceTerrain(city as CityConfig) } catch { return null }
}

