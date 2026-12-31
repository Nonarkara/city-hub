import { expect, test } from '@playwright/test'
import { summarisePm25 as summarise } from '../src/data/pm25-history'

const summarisePm25 = (p: unknown) => summarise(p, 'UTC', new Date('2026-12-15T09:00Z'))

/** 14 local days, one mean each; `gone` hours of a day come back as null. */
const feed = (means: number[], gone: Record<number, number> = {}) => {
  const time: string[] = [], pm2_5: (number | null)[] = [], us_aqi: number[] = []
  means.forEach((m, d) => { for (let h = 0; h < 24; h++) {
    time.push(`2026-12-${String(d + 1).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`)
    pm2_5.push(h < (gone[d] ?? 0) ? null : m); us_aqi.push(90)
  } })
  return { hourly: { time, pm2_5, us_aqi } }
}
const steady = (prev: number, last: number) => [...Array(7).fill(prev), ...Array(7).fill(last)]

test('the week is PM2.5 in µg/m³, never the air quality index', () => {
  expect(summarisePm25(feed(steady(20, 10)))).toEqual({ weekAvg: 10, daysOver: 0, weekVsPrev: -50 })
})

test('a day is over the WHO guideline only above 15, and only the last seven count', () => {
  const r = summarisePm25(feed([...Array(7).fill(40), 15, 15.1, 14, 30, 0, 15, 16]))
  expect(r.daysOver).toBe(3)
})

test('a day with too few hours gives no week, and an unknown earlier week gives no trend', () => {
  expect(() => summarisePm25(feed(steady(20, 10), { 9: 7 }))).toThrow(/too few/)
  expect(summarisePm25(feed(steady(20, 10), { 9: 6 })).weekAvg).toBe(10)
  expect(summarisePm25(feed(steady(20, 10), { 2: 7 })).weekVsPrev).toBeNull()
  expect(() => summarisePm25({})).toThrow()
})

test('a feed that stopped days ago is not this week', () => {
  expect(() => summarise(feed(steady(20, 10)), 'UTC', new Date('2026-12-17T09:00Z'))).toThrow(/too few/)
})

test('days are the city\'s own, also after the clocks change', () => {
  // Ljubljana left summer time on 25 Oct 2026: 24 Oct starts at 22:00 UTC, 26 Oct at 23:00 UTC.
  const time: string[] = [], pm2_5: number[] = []
  for (let t = Date.UTC(2026, 9, 12); t < Date.UTC(2026, 9, 29); t += 36e5) {
    time.push(new Date(t).toISOString().slice(0, 16))
    // Dirty only on the local day 27 Oct, 24 hours from 26 Oct 23:00 UTC; clean otherwise.
    pm2_5.push(t >= Date.UTC(2026, 9, 26, 23) && t < Date.UTC(2026, 9, 27, 23) ? 15.5 : 0)
  }
  expect(summarise({ hourly: { time, pm2_5 } }, 'Europe/Ljubljana', new Date('2026-10-28T09:00Z')).daysOver).toBe(1)
})
