import { expect, test } from '@playwright/test'
import { asOf, CANAL_COLOR, canalGeoJSON, fetchCanals, parseCanals, summariseCanals } from '../src/data/bma-canals'
import { computeCorrelations } from '../src/lib/correlations'

const NOW = Date.parse('2026-12-24T08:35:00+07:00')
const row = (o: object) => ({ water_code: 'WL.1', water_shortname_en: 'Khlong One', latitude: 13.7, longitude: 100.5, site_timestampEN: '2026/12/24 08:30', txtStatus_en: 'Normal', wl_in: -0.5, warning: 0.5, critical: 0.6, ...o })
const read = (...rows: object[]) => parseCanals(rows.map(row), NOW)

test("the city's verdict is carried, not worked out", () => {
  // Below its own printed limit, yet the city says critical (an outer gauge is over).
  expect(read({ txtStatus_en: 'Critical', wl_in: 0.1 })[0]).toMatchObject({ status: 'critical', level: 0.1 })
  // Below sea level is ordinary here.
  expect(read({})[0]).toMatchObject({ status: 'normal', level: -0.5 })
})

test('a gauge that is quiet, broken or old is silent and has no level', () => {
  for (const bad of [{ txtStatus_en: 'out of order' }, { txtStatus_en: 'temporarily out of order' }, { txtStatus_en: 'Something new' }, { wl_in: -99 }, { wl_in: null }, { wl_in: '' }, { site_timestampEN: '2026/12/24 07:10' }, { site_timestampEN: '2026/12/25 08:30' }, { site_timestampEN: null }])
    expect(read(bad)[0], JSON.stringify(bad)).toMatchObject({ status: 'silent', level: null })
})

test('every gauge is counted once, and too few answers is no answer', () => {
  const s = summariseCanals(read({}, { txtStatus_en: 'Alert', wl_in: 0.55 }, { txtStatus_en: 'Critical', wl_in: 0.7, water_shortname_en: 'Worst' }, { wl_in: null }))!
  expect(s).toMatchObject({ total: 4, reporting: 3, alert: 1, critical: 1 })
  expect(s.worst!.name).toBe('Worst')
  expect(summariseCanals(read({}, { wl_in: null }, { wl_in: null }))).toBeNull()
  // Silence must not hide the one gauge that is shouting.
  expect(summariseCanals(read({ txtStatus_en: 'Critical', wl_in: 0.7 }, { wl_in: null }, { wl_in: null }))).toMatchObject({ critical: 1, reporting: 1 })
  for (const reply of [null, {}, [], 'x', [{ water_code: 'a' }]]) expect(() => parseCanals(reply, NOW)).toThrow()
})

test('a high canal is reported as a reading, never as a flood forecast', () => {
  const s = summariseCanals(read({ txtStatus_en: 'Critical', wl_in: 0.7 }))
  const said = computeCorrelations([], s, [], [], 0, 0, 0)
  expect(said).toHaveLength(1)
  expect(said[0].detail).toContain('not a flood report')
  expect(JSON.stringify(said)).not.toMatch(/likely|within|expected|hours/)
  expect(computeCorrelations([], null, [], [], 0, 0, 0)).toEqual([])
})

test('a kept reading goes grey when it is an hour old, even with the feed down', async () => {
  const realFetch = globalThis.fetch, realNow = Date.now
  try {
    Date.now = () => NOW
    globalThis.fetch = async () => new Response(JSON.stringify([row({})]))
    expect((await fetchCanals('https://proxy.test'))[0].status).toBe('normal')
    globalThis.fetch = async () => { throw new Error('down') }
    Date.now = () => NOW + 50 * 60_000
    expect((await fetchCanals('https://proxy.test'))[0].status).toBe('normal')
    Date.now = () => NOW + 58 * 60_000 // read at 08:30, so 63 minutes old
    expect((await fetchCanals('https://proxy.test'))[0]).toMatchObject({ status: 'silent', level: null })
  } finally { globalThis.fetch = realFetch; Date.now = realNow }
})

test('silent is grey on the map', () => {
  const [dot] = canalGeoJSON(asOf(read({}), NOW + 3_600_000)).features
  expect(dot.properties).toMatchObject({ status: 'silent', level: null, color: CANAL_COLOR.silent })
  const [r, g, b] = CANAL_COLOR.silent.match(/[0-9a-f]{2}/g)!
  expect(r === g && g === b).toBe(true)
})

test('a multi-hazard card names only what was reported', () => {
  const s = summariseCanals(read(...[1, 2, 3].map((n) => ({ water_code: `C${n}`, txtStatus_en: 'Critical', wl_in: 0.7 }))))
  const card = computeCorrelations([], s, [], [], 60, 0, 2).find((i) => i.id === 'multi-hazard-stacking')!
  expect(card.detail).toBe('Reported now: PM2.5 at 60 µg/m³, flooding seen from satellite, 3 canal gauges marked critical.')
  expect(card.confidence).toBeUndefined()
})
