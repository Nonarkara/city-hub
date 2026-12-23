import { expect, test } from '@playwright/test'
import { computeVitals } from '../src/lib/risk'
import { generateRealityChecks } from '../src/lib/reality-check'
import { floodAnswer } from '../src/lib/flood-answer'

const flood = (count: number | null) => computeVitals(null, null, count, null, null).find((v) => v.id === 'flood')!

test('a flood feed that did not answer is a gap, never an all-clear', () => {
  expect(flood(null)).toMatchObject({ value: '—', sub: 'NO DATA' })
  expect(flood(0)).toMatchObject({ value: 'NONE', sub: 'NONE MAPPED TODAY' })
  expect(flood(3)).toMatchObject({ value: '3', unit: 'ZONES' })
  for (const v of [flood(null), flood(0)]) expect(`${v.value} ${v.sub}`).not.toMatch(/CLEAR/)
})

test('no flood reality check is made when the feed is unavailable', () => {
  const base = { pm25: 0, aqi: 0, congestionAvg: 0, citizenFloodReports: 0, heatIndex: 0, activeComplaints: 0, newsTone: -5, newsCount: 4, headlines: ['flood'] }
  expect(generateRealityChecks({ ...base, floodCount: null }).some((r) => r.topic === 'Flooding')).toBe(false)
  expect(generateRealityChecks({ ...base, floodCount: 0 }).some((r) => r.topic === 'Flooding')).toBe(true)
})

test("the flood service's own error is no answer, not zero floods", () => {
  for (const reply of [{ error: { code: 500 } }, {}, null, 'oops']) expect(() => floodAnswer(reply)).toThrow()
  expect(floodAnswer({ type: 'FeatureCollection', features: [] }).features).toEqual([])
})
