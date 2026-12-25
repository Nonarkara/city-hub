import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import {
  buildCoverBreakdown,
  buildLandPartition,
  buildRadarProfiles,
  buildWalkSeries,
  decollideLabels,
  placeScatterLabels,
  scatterBounds,
} from '../src/lib/compare-diagrams'

test('land partition sums to 100% and never fabricates values for missing input', () => {
  expect(buildLandPartition(null, { greenPct: 20 })).toBeNull()
  expect(buildLandPartition({ builtPct: 30 }, null)).toBeNull()

  const clean = buildLandPartition({ builtPct: 35 }, { greenPct: 25 })!
  expect(clean.builtPct).toBeCloseTo(35)
  expect(clean.greenPct).toBeCloseTo(25)
  expect(clean.openPct).toBeCloseTo(40)
  expect(clean.builtPct + clean.greenPct + clean.openPct).toBeCloseTo(100)

  // Slight overlap between eaves and canopy is clamped so total stays 100%.
  const overlap = buildLandPartition({ builtPct: 70 }, { greenPct: 45 })!
  expect(overlap.builtPct).toBe(70)
  expect(overlap.greenPct).toBe(30)
  expect(overlap.openPct).toBe(0)
})

test('cover breakdown partitions ESA WorldCover into 100%', () => {
  expect(buildCoverBreakdown(undefined)).toBeNull()
  const bd = buildCoverBreakdown({ treePct: 18, greenPct: 30, waterPct: 7 })!
  expect(bd.treePct).toBeCloseTo(18)
  expect(bd.lowPct).toBeCloseTo(12)
  expect(bd.waterPct).toBeCloseTo(7)
  expect(bd.otherPct).toBeCloseTo(63)
  expect(bd.treePct + bd.lowPct + bd.waterPct + bd.otherPct).toBeCloseTo(100)
})

test('radar profiles normalize present axes and leave missing axes null', () => {
  const bkk = CITIES.find((c) => c.id === 'bangkok')!
  const kranj = CITIES.find((c) => c.id === 'kranj')!
  const profiles = buildRadarProfiles([bkk, kranj], { bangkok: 50, kranj: null })

  expect(profiles).toHaveLength(2)
  // Bangkok has US AQI = 50 → (200 - 50) / 200 * 100 = 75
  expect(profiles[0].values[3]).toBeCloseTo(75)
  // Kranj has no AQI → stays null, never 0
  expect(profiles[1].values[3]).toBeNull()
  for (const p of profiles) {
    for (const v of p.values) {
      if (v !== null) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(100)
      }
    }
  }
})

test('walk series extracts 1..12 minute reach percentages honestly', () => {
  const bkk = CITIES.find((c) => c.id === 'bangkok')!
  const kranj = CITIES.find((c) => c.id === 'kranj')!
  const reach = [0, 5, 11, 18, 25, 33, 41, 48, 54, 60, 65, 69, 73]
  const series = buildWalkSeries([bkk, kranj], { bangkok: { reach }, kranj: null })
  expect(series).toHaveLength(1)
  expect(series[0].city.id).toBe('bangkok')
  expect(series[0].points).toHaveLength(12)
  expect(series[0].points[0]).toEqual({ minute: 1, pct: 5 })
  expect(series[0].points[11]).toEqual({ minute: 12, pct: 73 })
})

test('scatterBounds guards empty, single, and constant inputs without NaN', () => {
  expect(scatterBounds([]).span).toBeGreaterThan(0)
  const single = scatterBounds([42])
  expect(Number.isFinite(single.min)).toBe(true)
  expect(Number.isFinite(single.max)).toBe(true)
  expect(single.span).toBeGreaterThan(0)
  const flat = scatterBounds([10, 10, 10])
  expect(flat.span).toBeGreaterThan(0)
  const spread = scatterBounds([4.2, 300])
  expect(spread.min).toBe(0) // non-negative values must never emit negative axis bounds
  expect(spread.max).toBeGreaterThan(300)
  const signed = scatterBounds([-10, 20])
  expect(signed.min).toBeLessThan(-10)
  expect(signed.max).toBeGreaterThan(20)
})

test('decollideLabels separates close labels and clamps within bounds', () => {
  const placed = decollideLabels(
    [
      { id: 'a', y: 100 },
      { id: 'b', y: 101 },
      { id: 'c', y: 102 },
    ],
    10,
    20,
    110,
  )
  const ys = [placed.a, placed.b, placed.c].sort((m, n) => m - n)
  expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(10)
  expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(10)
  for (const y of ys) {
    expect(y).toBeGreaterThanOrEqual(20)
    expect(y).toBeLessThanOrEqual(110)
  }
})

test('placeScatterLabels avoids overlapping labels for adjacent dots', () => {
  const placements = placeScatterLabels(
    [
      { id: 'bkk', x: 100, y: 60, textWidth: 22 },
      { id: 'krj', x: 102, y: 61, textWidth: 22 },
    ],
    { left: 36, right: 252, top: 16, bottom: 100 },
  )
  expect(placements.bkk.anchor).not.toBe(placements.krj.anchor)
  for (const p of [placements.bkk, placements.krj]) {
    expect(p.x).toBeGreaterThanOrEqual(36)
    expect(p.x).toBeLessThanOrEqual(252)
    expect(p.y).toBeGreaterThanOrEqual(16)
    expect(p.y).toBeLessThanOrEqual(100)
  }
})

test('radar profiles handle missing first axis without breaking presence count', () => {
  const base = CITIES.find((c) => c.id === 'bangkok')!
  const synthetic = {
    ...base,
    id: 'synthetic-no-green',
    demographics: {
      ...base.demographics!,
      greenSpacePct: undefined,
    },
  }
  const [profile] = buildRadarProfiles([synthetic], { 'synthetic-no-green': 40 })
  expect(profile.values[0]).toBeNull()
  expect(profile.presentCount).toBeGreaterThanOrEqual(3)
})
