/** The population a city is measured against.
 *
 * Every city in the registry, measured once by `scripts/bake-measures.mjs`
 * with the app's own measurers, on one Overture release. A figure on screen
 * means nothing on its own — 37% built is high or low only against the others
 * — so the board draws the whole population behind every reading, and says
 * where a reading sits in it.
 *
 * A baked value is a measurement taken on `bakedAt`, not a live one: it is
 * shown as context, never as this city's current reading.
 */
import baked from '../data/city-measures.json' with { type: 'json' }

export interface BakedCity {
  id: string
  name: string
  country: string
  center: [number, number]
  values: Record<string, number | null>
  /** Share of building outlines a machine traced from satellite images. */
  tracedPct: number | null
  releases: { buildings: string | null; walk: string | null; syntax: string | null }
  failed: string[]
}

export interface Population {
  version: number
  bakedAt: string
  square: string
  method: string
  releases: string[]
  landCover: string
  cities: BakedCity[]
}

export const POPULATION = baked as unknown as Population

const cache = new Map<string, Array<{ id: string; name: string; value: number }>>()

/** Every reading of one measure, highest first. A city that could not be read is not in it. */
export function spread(measureId: string): Array<{ id: string; name: string; value: number }> {
  const hit = cache.get(measureId)
  if (hit) return hit
  const rows = POPULATION.cities
    .map((c) => ({ id: c.id, name: c.name, value: c.values[measureId] }))
    .filter((r): r is { id: string; name: string; value: number } => typeof r.value === 'number' && Number.isFinite(r.value))
    .sort((a, b) => b.value - a.value)
  cache.set(measureId, rows)
  return rows
}

export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Where a reading sits among the others: 1 is the highest. Equal readings share
 *  a place. `selfIncluded` says whether `values` already holds this reading —
 *  the board's fields do, a bare population does not. */
export function rankIn(values: number[], value: number | null | undefined, selfIncluded = true): { rank: number; of: number } | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return { rank: values.filter((v) => v > value).length + 1, of: values.length + (selfIncluded ? 0 : 1) }
}

/**
 * Where a reading sits among the baked cities, leaving out the city's own
 * baked reading: a registry city is ranked against the other nineteen rather
 * than against a copy of itself, and a typed city or chosen site is the
 * twenty-first.
 */
export function rankOf(measureId: string, value: number | null | undefined, selfId?: string): { rank: number; of: number } | null {
  return rankIn(spread(measureId).filter((r) => r.id !== selfId).map((r) => r.value), value, false)
}

/** Rank correlation between two measures across the population: how well the
 *  order of cities on one agrees with their order on the other. Ties are
 *  averaged, and a measure with too few shared readings returns null. */
export function rankCorrelation(xId: string, yId: string): { rho: number; n: number } | null {
  const x = new Map(spread(xId).map((r) => [r.id, r.value]))
  return rankCorrelationOf(spread(yId).filter((r) => x.has(r.id)).map((r) => ({ id: r.id, x: x.get(r.id)!, y: r.value })))
}

/** The same, over the pairs a chart is actually drawing — so the printed figure
 *  can never describe a different set of points than the ones on screen. */
export function rankCorrelationOf(pairs: Array<{ id: string; x: number; y: number }>): { rho: number; n: number } | null {
  const n = pairs.length
  if (n < 5) return null
  const ranks = (key: 'x' | 'y') => {
    const order = [...pairs].sort((a, b) => a[key] - b[key])
    const out = new Map<string, number>()
    for (let i = 0; i < order.length;) {
      let j = i
      while (j + 1 < order.length && order[j + 1][key] === order[i][key]) j++
      const shared = (i + j) / 2 + 1
      for (let k = i; k <= j; k++) out.set(order[k].id, shared)
      i = j + 1
    }
    return out
  }
  const rx = ranks('x'), ry = ranks('y')
  const mean = (n + 1) / 2
  let sxy = 0, sxx = 0, syy = 0
  for (const p of pairs) {
    const a = rx.get(p.id)! - mean, b = ry.get(p.id)! - mean
    sxy += a * b; sxx += a * a; syy += b * b
  }
  if (!sxx || !syy) return null
  return { rho: sxy / Math.sqrt(sxx * syy), n }
}

/** Is this city one of the baked ones? A site or a typed city is not. */
export const isBaked = (id: string) => POPULATION.cities.some((c) => c.id === id)

/** 1st, 2nd, 3rd, 4th … 21st. */
export const ordinal = (n: number) => `${n}${(['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th')}`
