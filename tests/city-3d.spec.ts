import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'

/**
 * A building has a height only if something recorded one.
 *
 * Until December 2026 the three shipped files carried a number for every
 * building: 98% of Kranj came from a table (house 6.5 m, church 18 m), 78% of
 * Ljubljana was a flat 9 m, and Bangkok's floor counts were multiplied by random
 * jitter so 6 floors read as 17.7 m. All were extruded in the same colours as
 * the few that were real.
 */
const coverage = JSON.parse(readFileSync('src/config/building-coverage.json', 'utf8')) as
  Record<string, Record<'total' | 'height' | 'floors' | 'satellite' | 'unknown', number>>
const SOURCES = ['height', 'floors', 'satellite'] as const

for (const city of CITIES.filter((c) => c.buildings3dUrl)) {
  test(`${city.name}: every height names its source, and the counts on screen are true`, () => {
    const { features } = JSON.parse(readFileSync(`public${city.buildings3dUrl}`, 'utf8')) as
      { features: Array<{ properties: { h?: number; src?: string; base?: number } }> }
    const count: Record<string, number> = { height: 0, floors: 0, satellite: 0, unknown: 0 }
    for (const { properties: p } of features) {
      if (p.src === undefined) { expect(p.h, 'a height nobody sourced').toBeUndefined(); count.unknown++; continue }
      expect(SOURCES).toContain(p.src)
      expect(p.h).toBeGreaterThan(0)
      expect(p.h).toBeLessThan(400)
      if (p.src === 'floors') expect(((p.h! / 3) * 2) % 1, `${p.h} m is not whole or half floors`).toBeCloseTo(0, 6)
      count[p.src]++
    }
    expect({ total: features.length, ...count }).toEqual((({ osmDate: _, ...n }) => n)(coverage[city.id] as never))
  })
}
