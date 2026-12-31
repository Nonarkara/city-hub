/**
 * The last two weeks of PM2.5 in µg/m³, as full days in the city's own time.
 * Modelled (CAMS, via Open-Meteo), not a station. Keyless.
 *
 * Not lib/historical-aqi: that one is the US air quality index, a different
 * scale, which cannot be held against a µg/m³ guideline.
 */
import { cachedFetch } from '../lib/cached-fetch'
import { openMeteoAt } from '../lib/open-meteo'
import { parseReading } from '../lib/reading'

/** WHO 24-hour PM2.5 guideline, µg/m³ (2021 revision). */
export const WHO_PM25 = 15

export interface Pm25Weeks {
  weekAvg:    number         // µg/m³, mean of the last 7 full days
  daysOver:   number         // of those 7, days whose mean is above WHO_PM25
  weekVsPrev: number | null  // % against the 7 days before; null when a day there is unknown
}

/** `payload` is in UTC. Days are cut here because the feed uses one offset for the whole range, an hour out after a clock change. */
export function summarisePm25(payload: unknown, timezone: string, now = new Date()): Pm25Weeks {
  const hourly = (payload as { hourly?: { time?: string[]; pm2_5?: unknown[] } })?.hourly
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const byDay = new Map<string, number[]>()
  hourly?.time?.forEach((t, i) => {
    const v = parseReading(hourly.pm2_5?.[i])
    if (v === null) return
    const day = local.format(new Date(`${t}Z`))
    byDay.set(day, [...(byDay.get(day) ?? []), v])
  })
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
  const today = Date.parse(local.format(now))
  /** Means of the seven full days ending `ago` days back, or null: every city is judged on whole weeks. */
  const week = (ago: number) => {
    const days = Array.from({ length: 7 }, (_, i) => byDay.get(new Date(today - (ago + i) * 86_400_000).toISOString().slice(0, 10)) ?? [])
    // A day needs three quarters of its hours before its mean counts.
    return days.every((h) => h.length >= 18) ? days.map(mean) : null
  }
  const last = week(1)
  if (!last) throw new Error('PM2.5: a day in the last week has too few readings')
  const prev = week(8)
  const prevAvg = prev && mean(prev)
  return {
    weekAvg: Math.round(mean(last) * 10) / 10,
    daysOver: last.filter((v) => v > WHO_PM25).length,
    weekVsPrev: prevAvg ? Math.round(((mean(last) - prevAvg) / prevAvg) * 100) : null,
  }
}

export function fetchPm25Weeks(lng: number, lat: number, timezone: string): Promise<Pm25Weeks> {
  return cachedFetch(`pm25-weeks/${lat.toFixed(2)},${lng.toFixed(2)}`, async () => summarisePm25(await openMeteoAt(
    'https://air-quality-api.open-meteo.com/v1/air-quality?hourly=pm2_5&past_days=15&forecast_days=1', lat, lng, 'UTC'), timezone), 60 * 60_000)
}
