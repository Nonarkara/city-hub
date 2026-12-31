/**
 * Shade: what the buildings of one square keep out of the sun, hour by hour.
 *
 * Conservation law: the picture is the figure.
 *   in shade + in sun = every cell with no building on it
 * and the cells counted are the cells drawn.
 *
 * A building with no height on record is assumed to be a low house, so it still
 * throws the short shadow a house throws; it is drawn grey and counted out loud.
 * Trees, hills and anything outside the square cast nothing. In a 500 m square that
 * would leave too much out, so there the buildings up to 250 m around it cast their
 * shadows in; only the square itself is drawn and counted. Estimated
 * heights can be out either way. So the share is written "about", and where
 * fewer than half the heights are known none is given: most of it would be ours.
 */
import type { CityConfig } from '../config/cities'
import { cachedFetch } from '../lib/cached-fetch'
import type { BuildingCoverage, HeightSource } from '../lib/city-3d'
import { timeoutSignal } from '../lib/request-timeout'
import { atLocalHour, sunAt, type Sun } from '../lib/sun'
import { fetchFormBuildings, fillRings, FORM_WINDOW_M, GRID, sideKey, sideOf, squareAround } from './city-form'

/** The hours on the ruler. */
export const SHADE_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
const ENOUGH = 0.5
/** A storey and a half. An assumption, never a reading. */
export const LOW_HOUSE_M = 4.5
export const assumeLow = (all: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: all.features.map((f) => (f.properties?.h ? f : { ...f, properties: { ...f.properties, h: LOW_HOUSE_M, src: 'assumed' } })),
})

/** Metres around a small square whose buildings still shade it. */
export const SHADE_REACH_M = 250

/** `cell` is metres across one cell; the outer `rim` cells shade but are not counted. */
export interface ShadeGrid { heights: Float32Array; roofs: Uint8Array; cell: number; rim?: number }
export interface ShadeHour { hour: number; sun: Sun; pct: number | null }
export interface CityShade {
  grid: ShadeGrid
  solids: GeoJSON.FeatureCollection
  coverage: BuildingCoverage
  /** Share of buildings with a height, 0 to 1. */
  known: number
  day: ShadeHour[]
  credit: string
}

/** Heights and roofs on the grid; row 0 is the north edge. */
export function shadeGrid(centre: [number, number], solids: GeoJSON.FeatureCollection, footprints: GeoJSON.FeatureCollection = solids, side = FORM_WINDOW_M): ShadeGrid {
  const win = squareAround(centre, side)
  const heights = new Float32Array(GRID * GRID), roofs = new Uint8Array(GRID * GRID)
  const paint = ({ features }: GeoJSON.FeatureCollection, mark: (from: number, to: number, h: number) => void) => {
    for (const { geometry: g, properties } of features) {
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
      for (const rings of polygons) fillRings(
        rings.map((ring) => ring.map(([lng, lat]) => ({ x: ((lng - win.west) / (win.east - win.west)) * GRID, y: ((win.north - lat) / (win.north - win.south)) * GRID }))),
        (from, to) => mark(from, to, Number(properties?.h) || 0))
    }
  }
  paint(solids, (from, to, h) => { for (let i = from; i < to; i++) if (h > heights[i]) heights[i] = h })
  paint(footprints, (from, to) => roofs.fill(1, from, to))
  return { heights, roofs, cell: side / GRID }
}

/** 1 where the sun does not reach. Every cell lies on exactly one line running
 *  away from the sun; walk each line once, carrying the height of the shadow
 *  and letting it sink with distance. */
export function castShade({ heights, cell }: ShadeGrid, sun: Sun): Uint8Array {
  const out = new Uint8Array(GRID * GRID)
  if (sun.altitude <= 0) return out.fill(1)
  const dx = -Math.sin((sun.azimuth * Math.PI) / 180), dy = Math.cos((sun.azimuth * Math.PI) / 180)
  const wide = Math.abs(dx) >= Math.abs(dy)
  const slope = wide ? dy / Math.abs(dx) : dx / Math.abs(dy)
  const back = (wide ? dx : dy) < 0
  const drop = cell * Math.hypot(1, slope) * Math.tan((sun.altitude * Math.PI) / 180)
  const off = Array.from({ length: GRID }, (_, i) => Math.round(slope * i))
  const last = off[GRID - 1]
  for (let k = -Math.max(0, last); k < GRID - Math.min(0, last); k++) {
    let shadow = 0
    for (let i = 0; i < GRID; i++) {
      const minor = k + off[i]
      if (minor < 0 || minor >= GRID) continue
      const major = back ? GRID - 1 - i : i
      const at = wide ? minor * GRID + major : major * GRID + minor
      shadow -= drop
      if (shadow > heights[at]) out[at] = 1
      else shadow = heights[at]
    }
  }
  return out
}

/** Share of the ground without a building on it that is in shade, percent. */
export function shadedPct({ roofs, rim = 0 }: ShadeGrid, shade: Uint8Array): number {
  let open = 0, dark = 0
  for (let y = rim; y < GRID - rim; y++) for (let i = y * GRID + rim; i < (y + 1) * GRID - rim; i++) if (!roofs[i]) { open++; dark += shade[i] }
  return open ? (dark / open) * 100 : 0
}

export function fetchCityShade(city: Pick<CityConfig, 'id' | 'center' | 'side' | 'timezone' | 'buildings3dUrl'>): Promise<CityShade> {
  return cachedFetch(`form/shade/${city.center.join()}${sideKey(city)}`, async () => {
    // Bangkok's own file knows three heights in four, Overture one in four.
    const own = city.id === 'bangkok' && city.buildings3dUrl
    let solids: GeoJSON.FeatureCollection, footprints: GeoJSON.FeatureCollection, coverage: BuildingCoverage, credit: string
    if (own) {
      const res = await fetch(own, { signal: timeoutSignal(60_000) })
      if (!res.ok) throw new Error(`Buildings ${res.status}`)
      const win = squareAround(city.center, FORM_WINDOW_M)
      const all = (await res.json()) as GeoJSON.FeatureCollection
      solids = footprints = { type: 'FeatureCollection', features: all.features.filter(({ geometry: g }) => {
        const ring = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : []
        return ring.some(([lng, lat]) => lng > win.west && lng < win.east && lat > win.south && lat < win.north)
      }) }
      const having = (src?: HeightSource) => solids.features.filter((f) => f.properties?.src === src).length
      coverage = { total: solids.features.length, height: having('height'), floors: having('floors'), satellite: having('satellite'), unknown: having(undefined), osmDate: (await import('../config/building-coverage.json')).default.bangkok.osmDate }
      credit = '© OpenStreetMap contributors · Google Open Buildings 2.5D'
    } else {
      ({ solids, footprints, coverage } = await fetchFormBuildings(city))
      credit = '© OpenStreetMap contributors · Overture Maps'
    }
    const known = 1 - coverage.unknown / coverage.total
    solids = assumeLow(solids)
    const side = sideOf(city), rim = side < FORM_WINDOW_M ? SHADE_REACH_M : 0
    const around = rim ? await fetchFormBuildings({ center: city.center }) : null
    const grid = shadeGrid(city.center, around ? assumeLow(around.solids) : solids, around?.footprints ?? footprints, side + 2 * rim)
    grid.rim = rim / grid.cell
    const day = SHADE_HOURS.map((hour): ShadeHour => {
      const sun = sunAt(atLocalHour(city.timezone, hour), city.center)
      return { hour, sun, pct: known < ENOUGH || sun.altitude <= 0 ? null : shadedPct(grid, castShade(grid, sun)) }
    })
    return { grid, solids, coverage, known, day, credit }
  }, 3_600_000)
}
