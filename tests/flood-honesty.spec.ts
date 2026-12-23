import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { generateMorningBrief } from '../src/lib/intelligence'
import { computeAlerts, computeVitals } from '../src/lib/risk'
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

const calm = { aqi: { usAqi: 42, pm25: 8, pm10: 15, no2: 5 } as never, weather: { feelsLike: 31, temp: 29, windSpeed: 5, windCardinal: 'NW' } as never }

test('with everything else calm, a silent flood feed still never reads as normal', () => {
  const said = (floods: number | null, citizens: number | null) => computeAlerts(null, calm.weather, floods, calm.aqi, citizens).map((a) => `${a.level} ${a.headline} ${a.detail}`).join(' ')
  for (const text of [said(null, 0), said(null, null), said(0, null)]) {
    expect(text).toContain('not an all-clear')
    expect(text).not.toMatch(/NORMAL|good |acceptable/)
  }
  expect(said(null, 0)).toContain('NO FLOOD READING')
  expect(said(null, 3)).toMatch(/CITIZEN FLOOD REPORTS.*NO FLOOD READING/)
  expect(said(0, 0)).toMatch(/^good NOTHING ABOVE THRESHOLD/)

  const brief = generateMorningBrief(null, calm.weather, null, calm.aqi, null, [], null)
  expect(brief.status).toBe('INCOMPLETE')
  expect(brief.paragraphs.join(' ')).toContain('no flood reading')
  expect(brief.gaps[0].headline).toBe('GAP: No flood reading')
  expect(generateMorningBrief(null, calm.weather, 0, calm.aqi, null, [], null).status).toBe('NORMAL')
})

test('all fifty districts carry the names citizens report under', () => {
  const names = JSON.parse(readFileSync('public/geo/bangkok-khet.geojson', 'utf8')).features.map((f: { properties: { name_th: string } }) => f.properties.name_th) as string[]
  expect(new Set(names).size).toBe(50)
  for (const n of ['บางกะปิ', 'หลักสี่', 'ทวีวัฒนา', 'ธนบุรี']) expect(names).toContain(n)
  for (const n of names) expect(n).toMatch(/^[\u0E00-\u0E7F]+$/)
})

test('reality checks never argue from an empty satellite map or a missing reading', () => {
  const silent = { pm25: null, aqi: null, congestionAvg: null, floodCount: null, citizenFloodReports: null, heatIndex: null, activeComplaints: null, newsTone: -5, newsCount: 4, headlines: ['flood'] }
  expect(generateRealityChecks(silent)).toEqual([])
  const flooding = (citizens: number | null) => generateRealityChecks({ ...silent, floodCount: 0, citizenFloodReports: citizens })[0]
  for (const n of [0, 3, null]) {
    expect(flooding(n).verdict, String(n)).toBe('UNCLEAR')
    expect(flooding(n).explanation).toContain('misses street flooding')
  }
  // PM2.5 alone still counts: 90 is not "normal" because the AQI is missing.
  const air = generateRealityChecks({ ...silent, pm25: 90, newsTone: 0 })[0]
  expect(air.measured.level).not.toBe('good')
  expect(air.explanation).not.toMatch(/normal|within/)
})

test('silent citizen reports leave the brief incomplete', () => {
  const brief = generateMorningBrief(null, calm.weather, 0, calm.aqi, null, null, null)
  expect(brief.status).toBe('INCOMPLETE')
  expect(brief.gaps.map((g) => g.headline)).toContain('GAP: No citizen flood reports')
})

test('one mapped flood zone is a flood, whatever the news says', () => {
  for (const newsTone of [-8, -2, 0, 2]) for (const citizenFloodReports of [0, 3, null]) {
    const [flood] = generateRealityChecks({ pm25: null, aqi: null, congestionAvg: null, heatIndex: null, activeComplaints: null, floodCount: 1, citizenFloodReports, newsTone, newsCount: 2, headlines: [] })
    expect(flood.verdict).toBe(newsTone > 0 ? 'UNDERSTATED' : 'CONFIRMED')
    expect(flood.explanation).toMatch(/^1 flood zone/)
  }
})

test('residents reporting floods are enough to change the status', () => {
  const ticket = { description: 'น้ำท่วม', problem_type_fondue: [], coords: [100.5, 13.7] } as never
  const brief = (n: number) => generateMorningBrief(null, calm.weather, 0, calm.aqi, null, Array(n).fill(ticket), null).status
  expect([brief(0), brief(1), brief(5), brief(12)]).toEqual(['NORMAL', 'ADVISORY', 'ELEVATED', 'CRITICAL'])
})
