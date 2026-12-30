/**
 * Building height, in bands a reader can name. A building with no height on
 * record is its own class: never guessed into a band.
 */
export type HeightBand = 'none' | 'low' | 'mid' | 'high' | 'tower'

export const HEIGHT_BANDS: Array<{ id: HeightBand; label: string; max: number | null; ink: string }> = [
  { id: 'low', label: 'under 8 m', max: 8, ink: '#d8c4a0' },
  { id: 'mid', label: '8–16 m', max: 16, ink: '#c4a06a' },
  { id: 'high', label: '16–32 m', max: 32, ink: '#8a5a28' },
  { id: 'tower', label: '32 m and over', max: null, ink: '#4d2600' },
  { id: 'none', label: 'no height on record', max: null, ink: '#9a9890' },
]

export const HEIGHT_INK = Object.fromEntries(HEIGHT_BANDS.map((b) => [b.id, b.ink])) as Record<HeightBand, string>

/** Missing or non-positive height stays unknown. Never filled in. */
export function heightBand(h: unknown): HeightBand {
  if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0) return 'none'
  if (h < 8) return 'low'
  if (h < 16) return 'mid'
  if (h < 32) return 'high'
  return 'tower'
}

export function heightBandCounts(features: Array<{ properties?: { h?: unknown } | null }>): Record<HeightBand, number> {
  const counts: Record<HeightBand, number> = { none: 0, low: 0, mid: 0, high: 0, tower: 0 }
  for (const f of features) counts[heightBand(f.properties?.h)]++
  return counts
}

/** MapLibre fill: unknown is grey, and only a recorded height takes a band. */
export const HEIGHT_FILL = [
  'case',
  ['!', ['has', 'h']], HEIGHT_INK.none,
  ['<', ['get', 'h'], 8], HEIGHT_INK.low,
  ['<', ['get', 'h'], 16], HEIGHT_INK.mid,
  ['<', ['get', 'h'], 32], HEIGHT_INK.high,
  HEIGHT_INK.tower,
]
