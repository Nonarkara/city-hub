/**
 * Pure data builders for CompareDiagrams.
 *
 * Honesty laws:
 * - Missing values stay null / omitted; never substitute 0.
 * - Normalized radar axes use explicit, cited fixed scales (0..100).
 * - Scatter bounds guard against empty, single-point, and constant series.
 */
import type { CityConfig } from '../config/cities'
import type { FormBuildings, FormGreen } from '../data/city-form'
import type { CityImage } from '../data/city-image'
import type { CityWalk } from '../data/city-walk'
import { MAX_MINUTES } from '../data/city-walk'

/** Wada-harmonized categorical series colors (zero Tailwind indigo/violet). */
export const SERIES_COLORS = [
  '#f99d1b', // Wada Yellow Orange (Plate 002)
  '#5b8ab0', // Steel Blue (Dark Tyrian family)
  '#34d399', // Canopy Emerald
  '#e07a5f', // Terracotta / English Red family
  '#c5a56e', // Wada Isabella Color
  '#b0c8d4', // Water Mist
  '#d96629', // Wada English Red
  '#90b870', // Low Green
] as const

export interface LandPartition {
  builtPct: number
  greenPct: number
  openPct: number
}

/** Built vs. green vs. open & streets inside the 2 × 2 km square. */
export function buildLandPartition(
  buildings: Pick<FormBuildings, 'builtPct'> | null | undefined,
  green: Pick<FormGreen, 'greenPct'> | null | undefined,
): LandPartition | null {
  if (!buildings || !green) return null
  if (!Number.isFinite(buildings.builtPct) || !Number.isFinite(green.greenPct)) return null
  const built = Math.max(0, Math.min(100, buildings.builtPct))
  // Buildings and canopy can overlap slightly (courtyard trees / eaves).
  // Clamp green to the remaining uncovered share so the stacked bar totals 100%.
  const remaining = Math.max(0, 100 - built)
  const g = Math.max(0, Math.min(remaining, green.greenPct))
  const open = Math.max(0, 100 - built - g)
  return { builtPct: built, greenPct: g, openPct: open }
}

export interface CoverBreakdown {
  treePct: number
  lowPct: number
  waterPct: number
  otherPct: number
}

/** ESA WorldCover 100% stacked breakdown. */
export function buildCoverBreakdown(
  green: Pick<FormGreen, 'treePct' | 'greenPct' | 'waterPct'> | null | undefined,
): CoverBreakdown | null {
  if (!green) return null
  const tree = Math.max(0, Math.min(100, green.treePct))
  const low = Math.max(0, Math.min(100 - tree, green.greenPct - green.treePct))
  const water = Math.max(0, Math.min(100 - tree - low, green.waterPct))
  const other = Math.max(0, 100 - tree - low - water)
  return { treePct: tree, lowPct: low, waterPct: water, otherPct: other }
}

export interface RadarAxis {
  id: string
  label: string
  shortLabel: string
  note: string
}

export const RADAR_AXES: RadarAxis[] = [
  { id: 'green', label: 'Green %', shortLabel: 'GRN', note: '0–60%+ city area' },
  { id: 'walk', label: 'Walkability', shortLabel: 'WLK', note: '0–100 score' },
  { id: 'equity', label: 'Equality', shortLabel: 'EQL', note: '1 − Gini (0.2–0.7)' },
  { id: 'air', label: 'Clean air', shortLabel: 'AIR', note: 'US AQI 0–200 inverted' },
  { id: 'flow', label: 'Free flow', shortLabel: 'FLW', note: '100 − congestion %' },
]

export interface RadarCityProfile {
  city: CityConfig
  color: string
  values: Array<number | null> // 0..100 or null when missing
  presentCount: number
}

export function buildRadarProfiles(
  cities: CityConfig[],
  aqiByCity: Record<string, number | null | undefined>,
): RadarCityProfile[] {
  return cities.slice(0, 4).map((city, idx) => {
    const d = city.demographics
    const aqi = aqiByCity[city.id]
    const clamp = (v: number) => Math.max(0, Math.min(100, v))
    const values: Array<number | null> = [
      d?.greenSpacePct != null && Number.isFinite(d.greenSpacePct)
        ? clamp((d.greenSpacePct / 60) * 100)
        : null,
      d?.walkabilityScore != null && Number.isFinite(d.walkabilityScore)
        ? clamp(d.walkabilityScore)
        : null,
      d?.giniCoefficient != null && Number.isFinite(d.giniCoefficient)
        ? clamp(((0.7 - d.giniCoefficient) / 0.5) * 100)
        : null,
      aqi != null && Number.isFinite(aqi)
        ? clamp(((200 - aqi) / 200) * 100)
        : null,
      d?.trafficCongestionPct != null && Number.isFinite(d.trafficCongestionPct)
        ? clamp(100 - d.trafficCongestionPct)
        : null,
    ]
    return {
      city,
      color: SERIES_COLORS[idx % SERIES_COLORS.length],
      values,
      presentCount: values.filter((v) => v !== null).length,
    }
  })
}

export interface WalkSeries {
  city: CityConfig
  color: string
  points: Array<{ minute: number; pct: number }>
}

export function buildWalkSeries(
  cities: CityConfig[],
  walkByCity: Record<string, Pick<CityWalk, 'reach'> | null | undefined>,
): WalkSeries[] {
  const out: WalkSeries[] = []
  cities.forEach((city, idx) => {
    const walk = walkByCity[city.id]
    if (!walk || !Array.isArray(walk.reach)) return
    const points: Array<{ minute: number; pct: number }> = []
    for (let m = 1; m <= MAX_MINUTES; m++) {
      const val = walk.reach[m]
      if (typeof val === 'number' && Number.isFinite(val)) {
        points.push({ minute: m, pct: Math.max(0, Math.min(100, val)) })
      }
    }
    if (points.length >= 2) {
      out.push({ city, color: SERIES_COLORS[idx % SERIES_COLORS.length], points })
    }
  })
  return out
}

export interface AxisBounds {
  min: number
  max: number
  span: number
}

export function scatterBounds(values: number[]): AxisBounds {
  const finite = values.filter((v) => Number.isFinite(v))
  if (finite.length === 0) return { min: 0, max: 1, span: 1 }
  const allNonNeg = finite.every((v) => v >= 0)
  let min = Math.min(...finite)
  let max = Math.max(...finite)
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1
    min -= pad
    max += pad
  } else {
    const pad = (max - min) * 0.08
    min -= pad
    max += pad
  }
  // Never emit impossible negative axis bounds for non-negative physical quantities.
  if (allNonNeg && min < 0) min = 0
  return { min, max, span: Math.max(1e-6, max - min) }
}

export interface LynchBreakdown {
  paths: { linked: number; sparse: number; detached: number; total: number }
  edges: { seam: number; partial: number; barrier: number; total: number }
  nodes: { anchored: number; memorable: number; shapeless: number; quiet: number; total: number }
  grainPct: number
  grained: boolean
}

export function buildLynchSummary(image: CityImage | null | undefined): LynchBreakdown | null {
  if (!image) return null
  const ps = image.pathSummary
  const es = image.edgeSummary
  const ns = image.nodeSummary
  return {
    paths: {
      linked: ps.linked,
      sparse: ps.sparse,
      detached: ps.detached,
      total: ps.linked + ps.sparse + ps.detached,
    },
    edges: {
      seam: es.seam,
      partial: es.partial,
      barrier: es.barrier,
      total: es.seam + es.partial + es.barrier,
    },
    nodes: {
      anchored: ns.anchored,
      memorable: ns.memorable,
      shapeless: ns.shapeless,
      quiet: ns.quiet,
      total: ns.anchored + ns.memorable + ns.shapeless + ns.quiet,
    },
    grainPct: Math.round(image.pathGrain.concentration * 100),
    grained: image.pathGrain.grained,
  }
}

export interface LabelYItem {
  id: string
  y: number
}

/** Spread vertically close chart labels apart by at least `minGap` within `[minY, maxY]`. */
export function decollideLabels(
  items: LabelYItem[],
  minGap: number,
  minY: number,
  maxY: number,
): Record<string, number> {
  if (items.length === 0) return {}
  const sorted = items
    .map((item) => ({ id: item.id, y: Math.max(minY, Math.min(maxY, item.y)) }))
    .sort((a, b) => a.y - b.y)

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) {
      sorted[i].y = sorted[i - 1].y + minGap
    }
  }

  // Pull back up from maxY if the forward pass pushed past the bottom bound.
  if (sorted[sorted.length - 1].y > maxY) {
    sorted[sorted.length - 1].y = maxY
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) {
        sorted[i].y = sorted[i + 1].y - minGap
      }
    }
    if (sorted[0].y < minY) {
      sorted[0].y = minY
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].y - sorted[i - 1].y < minGap) {
          sorted[i].y = Math.min(maxY, sorted[i - 1].y + minGap)
        }
      }
    }
  }

  const out: Record<string, number> = {}
  for (const item of sorted) out[item.id] = item.y
  return out
}

export interface ScatterLabelPoint {
  id: string
  x: number
  y: number
  textWidth?: number
}

export interface ScatterLabelPlacement {
  x: number
  y: number
  anchor: 'start' | 'end' | 'middle'
}

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const boxesOverlap = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/** Place short scatter labels on the first non-colliding candidate around each dot. */
export function placeScatterLabels(
  points: ScatterLabelPoint[],
  bounds: { left: number; right: number; top: number; bottom: number },
): Record<string, ScatterLabelPlacement> {
  const placed: Box[] = []
  const dotBoxes: Box[] = points.map((p) => ({
    left: p.x - 4.5,
    right: p.x + 4.5,
    top: p.y - 4.5,
    bottom: p.y + 4.5,
  }))
  const LH = 10
  const out: Record<string, ScatterLabelPlacement> = {}

  for (let idx = 0; idx < points.length; idx++) {
    const p = points[idx]
    const w = p.textWidth ?? 22
    const candidates: Array<ScatterLabelPlacement & { box: Box }> = [
      { x: p.x + 6, y: p.y + 3, anchor: 'start', box: { left: p.x + 5, right: p.x + 6 + w, top: p.y - 6, bottom: p.y + 4 } },
      { x: p.x - 6, y: p.y + 3, anchor: 'end', box: { left: p.x - 6 - w, right: p.x - 5, top: p.y - 6, bottom: p.y + 4 } },
      { x: p.x, y: p.y - 7, anchor: 'middle', box: { left: p.x - w / 2, right: p.x + w / 2, top: p.y - 7 - LH, bottom: p.y - 6 } },
      { x: p.x, y: p.y + 13, anchor: 'middle', box: { left: p.x - w / 2, right: p.x + w / 2, top: p.y + 5, bottom: p.y + 5 + LH } },
    ]
    const inside = (b: Box) =>
      b.left >= bounds.left && b.right <= bounds.right && b.top >= bounds.top && b.bottom <= bounds.bottom

    let best = candidates[0]
    let found = false
    for (const c of candidates) {
      if (!inside(c.box)) continue
      const hitsLabel = placed.some((b) => boxesOverlap(c.box, b))
      const hitsOtherDot = dotBoxes.some((b, j) => j !== idx && boxesOverlap(c.box, b))
      if (!hitsLabel && !hitsOtherDot) {
        best = c
        found = true
        break
      }
    }
    if (!found) {
      const anyInside = candidates.find((c) => inside(c.box))
      if (anyInside) best = anyInside
    }
    placed.push(best.box)
    out[p.id] = { x: best.x, y: best.y, anchor: best.anchor }
  }

  return out
}

export function nearGreenShare(
  buildings: Pick<FormBuildings, 'centres'> | null | undefined,
  green: Pick<FormGreen, 'near'> | null | undefined,
): number | null {
  if (!buildings || !green || buildings.centres.length === 0) return null
  const hits = buildings.centres.filter(([lng, lat]) => green.near(lng, lat)).length
  return (hits / buildings.centres.length) * 100
}
