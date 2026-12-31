import { expect, test } from '@playwright/test'
import { parseAQIForecast } from '../src/data/openmeteo-forecast'
import { gapPath, missingHours, parseReading, unbroken } from '../src/lib/reading'
import { predictAndPrepare } from '../src/lib/predict-prepare'
import { generateMorningBrief } from '../src/lib/intelligence'
import { computeInsightCards } from '../src/lib/insight-cards'

const now = new Date('2026-12-31T05:20:00Z')
const answer = (us_aqi: unknown[]) => ({ hourly: { time: us_aqi.map((_, i) => `2026-12-31T${String(i + 4).padStart(2, '0')}:00`), us_aqi } })

test('an hour without an air reading stays missing, never 0', () => {
  // The first row is 04:00, already past; "now" is the 05:00 row.
  const f = parseAQIForecast(answer([90, null, 41.6, null, 63]), 'Asia/Bangkok', 24, now)
  expect(f.hours.map((h) => h.usAqi)).toEqual([null, 42, null, 63])
  expect(f).toMatchObject({ currentAqi: null, peakAqi: 63, peakHour: '15:00', peakLevel: 'moderate' })
  expect(missingHours(f.hours)).toBe(' · 2 H NO DATA')
})

test('a real 0 is kept, and a full forecast mentions no gap', () => {
  const f = parseAQIForecast(answer([0, 0, 12]), 'UTC', 24, now)
  expect(f.currentAqi).toBe(0)
  expect(missingHours(f.hours)).toBe('')
})

test('no reading at all is no forecast', () => {
  for (const reply of [answer([null, null, null]), answer([]), { hourly: { time: ['2026-12-31T05:00'] } }, {}, null])
    expect(() => parseAQIForecast(reply, 'UTC', 24, now)).toThrow()
})

test('a sensor that is offline has no reading', () => {
  for (const v of [null, undefined, '', ' ', '-1', -1, 'n/a', NaN]) expect(parseReading(v)).toBeNull()
  expect([parseReading('12.5'), parseReading(0), parseReading('0')]).toEqual([12.5, 0, 0])
})

test('a trend never joins hours across a gap', () => {
  expect(unbroken([[10, 'a'], [null, 'b'], ['12', 'c'], [30, 'd']])).toEqual([[12, 'c'], [30, 'd']])
  expect(unbroken([[10, 'a'], [null, 'b']])).toEqual([])
  expect(unbroken([[0, 'a'], [1, 'b']])).toHaveLength(2)
})

test('a line breaks where the reading is missing', () => {
  expect(gapPath([1, 2, null, 4], (i) => i, (v) => v)).toBe('M0.0,1.0h0 L1.0,2.0 M3.0,4.0h0')
  expect(gapPath([null, null], (i) => i, (v) => v)).toBe('')
})

test('advice is not built on a forecast that is mostly missing', () => {
  const city = { id: 'x', name: 'X', tier: 'lite' } as never
  const f = parseAQIForecast(answer([null, 160, 170, null, null, null, null, null]), 'UTC', 24, now)
  expect(predictAndPrepare(city, f)).toBeNull()
})

test('missing wind is not reported as still air', () => {
  const base = { districts: [], alerts: [], anomalies: [], pm25History: [], aqiHistory: [], traffyCounts: [], currentPM25: 60, currentAQI: 150, weatherTemp: 30, floodCount: 0 }
  const says = (weatherWind: number | null) => computeInsightCards({ ...base, weatherWind }).some((c) => /Stagnant/.test(c.headline))
  expect([says(null), says(2)]).toEqual([false, true])
})

test('a brief without enough history does not call the air stable', () => {
  const brief = (hours: number) => generateMorningBrief({ pm25: 30, level: 'moderate', max24h: 30, history24h: Array.from({ length: hours }, () => [30, 't'] as [number, string]) }, null, null, null, null, null, null).paragraphs.join(' ')
  expect(brief(0)).toContain('above safe limits')
  expect(brief(0)).not.toMatch(/stable/i)
  expect(brief(6)).toMatch(/stable/i)
})
