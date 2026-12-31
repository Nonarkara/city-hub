import { assumeLow, LOW_HOUSE_M } from '../src/data/city-shade'
import { expect, test } from '@playwright/test'
import { GRID } from '../src/data/city-form'
import { castShade, shadedPct } from '../src/data/city-shade'
import { atLocalHour, compass, sunAt } from '../src/lib/sun'
import { weatherNow } from '../src/lib/weather-fx'

const BANGKOK: [number, number] = [100.5018, 13.7563]

test('the sun is where the almanac puts it', () => {
  // At the June solstice's solar noon on the Greenwich meridian the sun stands
  // at 90 - latitude + 23.44, due south.
  const s = sunAt(new Date('2026-06-21T12:02:00Z'), [0, 51.4779])
  expect(s.altitude).toBeCloseTo(90 - 51.4779 + 23.44, 0)
  expect(Math.abs(s.azimuth - 180)).toBeLessThan(1.5)
  // December noon in Bangkok: 90 - 13.76 - 23.4.
  const noon = sunAt(new Date('2026-12-21T05:16:00Z'), BANGKOK)
  expect(Math.abs(noon.altitude - 52.8)).toBeLessThan(0.5)
  expect(compass(sunAt(atLocalHour('Asia/Bangkok', 8, new Date('2026-12-21T05:00:00Z')), BANGKOK).azimuth)).toBe('SE')
  expect(sunAt(atLocalHour('Asia/Bangkok', 23, new Date('2026-12-21T05:00:00Z')), BANGKOK).altitude).toBeLessThan(0)
})

test('an hour is the city clock, on both sides of a clock change', () => {
  for (const day of ['2026-01-10', '2026-07-10', '2026-10-25']) {
    const at = atLocalHour('Europe/Warsaw', 15, new Date(`${day}T09:00:00Z`))
    expect(at.toLocaleTimeString('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' })).toBe('15:00')
  }
})

test('a 100 m tower throws a shadow of its own length, away from the sun', () => {
  const heights = new Float32Array(GRID * GRID), roofs = new Uint8Array(GRID * GRID)
  const at = (GRID / 2) * GRID + GRID / 2
  heights[at] = 100; roofs[at] = 1
  // Cells are 2 m. Sun at 45 degrees: 100 m tall, 100 m long, 50 cells.
  for (const [azimuth, step] of [[180, -GRID], [0, GRID], [90, -1], [270, 1]] as const) {
    const shade = castShade({ heights, roofs, cell: 2 }, { azimuth, altitude: 45 })
    expect(shade.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(49)
    expect(shade.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(50)
    expect(shade[at + 48 * step]).toBe(1)
    expect(shade[at - step]).toBe(0)
    expect(shade[at + 52 * step]).toBe(0)
  }
  // A lower sun, a longer shadow; at night, nothing is lit.
  const grid = { heights, roofs, cell: 2 }
  expect(shadedPct(grid, castShade(grid, { azimuth: 180, altitude: 20 }))).toBeGreaterThan(shadedPct(grid, castShade(grid, { azimuth: 180, altitude: 45 })))
  expect(shadedPct(grid, castShade(grid, { azimuth: 180, altitude: -1 }))).toBe(100)
})

test('live weather draws only what the reading says is falling', () => {
  expect(weatherNow({ condition: 'SNOW' })).toBe('snow')
  expect(weatherNow({ condition: 'TSTM' })).toBe('storm')
  expect(weatherNow({ condition: 'OVC' })).toBeUndefined()
  expect(weatherNow(null)).toBeUndefined()
})

test('a house with no recorded height is assumed low and still casts a shadow', () => {
  const house = (properties: object) => ({ type: 'Feature' as const, properties, geometry: { type: 'Point' as const, coordinates: [0, 0] } })
  const out = assumeLow({ type: 'FeatureCollection', features: [house({}), house({ h: 30, src: 'height' })] })
  expect(out.features.map((f) => [f.properties?.h, f.properties?.src])).toEqual([[LOW_HOUSE_M, 'assumed'], [30, 'height']])
})
