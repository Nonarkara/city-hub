/**
 * Open-Meteo Air Quality — 24h hourly forecast.
 * Same CORS-safe, no-auth endpoint as the current-AQI fetch but with hourly forecast.
 * TTL: 30 min (forecast changes slowly).
 */
import { cachedFetch } from '../lib/cached-fetch'
import { aqiToRisk, type RiskLevel } from '../lib/risk'
import { openMeteo } from '../lib/open-meteo'
import { parseReading } from '../lib/reading'

const TTL = 30 * 60_000

export interface AQIForecastHour {
  time: string   // ISO string
  usAqi: number | null   // null = no reading for this hour
}

export interface AQIForecast {
  hours: AQIForecastHour[]   // next 24h from current time
  peakAqi: number
  peakHour: string           // "16:00"
  peakLevel: RiskLevel
  currentAqi: number | null
}

/** Hours without a reading stay null. With no reading at all there is no forecast, so it throws. */
export function parseAQIForecast(payload: unknown, timezone: string, hoursAhead: number, now = new Date()): AQIForecast {
  const hourly = (payload as { hourly?: { time?: string[]; us_aqi?: unknown[] } } | null)?.hourly
  const times = hourly?.time ?? []
  // Slice from current hour forward
  const from = Math.max(0, times.findIndex((t) => t.startsWith(now.toISOString().slice(0, 13))))
  const hours: AQIForecastHour[] = times.slice(from, from + hoursAhead).map((time, i) => {
    const v = parseReading(hourly?.us_aqi?.[from + i])
    return { time, usAqi: v == null ? null : Math.round(v) }
  })

  const known = hours.map((h) => h.usAqi).filter((v): v is number => v !== null)
  if (!known.length) throw new Error('Open-Meteo has no AQI forecast for these hours')
  const peakAqi = Math.max(...known)
  // hours[].time is UTC (timezone=UTC in the request) but lacks a 'Z' suffix — parse it
  // explicitly as UTC, then render in the city's timezone for display.
  const peakTime = hours.find((h) => h.usAqi === peakAqi)!.time
  const peakHour = new Date(peakTime.endsWith('Z') ? peakTime : `${peakTime}Z`)
    .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone })

  return { hours, peakAqi, peakHour, peakLevel: aqiToRisk(peakAqi), currentAqi: hours[0].usAqi }
}

/** Generic — fetch an N-hour AQI forecast for any [lng, lat]. Default 24h so
 *  existing callers (ComparisonPanel's "24H PEAK") are unchanged. */
export async function fetchAQIForecast(lng: number, lat: number, timezone = 'Asia/Bangkok', hoursAhead = 24): Promise<AQIForecast> {
  const cacheKey = `openmeteo/aqi-forecast/${lat.toFixed(3)},${lng.toFixed(3)}/${hoursAhead}`
  return cachedFetch(cacheKey, async () => {
    const days = Math.min(7, Math.max(2, Math.ceil((hoursAhead + 12) / 24)))
    const url =
      'https://air-quality-api.open-meteo.com/v1/air-quality' +
      `?latitude=${lat}&longitude=${lng}` +
      '&hourly=us_aqi' +
      `&forecast_days=${days}` +
      // Request UTC so hourly.time strings align with Date.toISOString() above;
      // the city timezone is only used to render peakHour for display.
      '&timezone=UTC'
    return parseAQIForecast(await openMeteo(url), timezone, hoursAhead)
  }, TTL)
}

/** Bangkok wrapper. */
export async function bangkokAQIForecast(): Promise<AQIForecast> {
  return fetchAQIForecast(100.5018, 13.7563, 'Asia/Bangkok')
}

export interface TempForecastHour {
  time:       string
  temp:       number | null
  rainChance: number | null   // 0–100 precipitation probability (ECMWF)
}

/**
 * Hourly 2m temperature forecast — uses ECMWF IFS 0.4° model (free since
 * October 2025, fully open data). 10-day window at 1h resolution.
 * Falls back to Open-Meteo's default multi-model blend if ECMWF is unavailable.
 */
export async function fetchTempForecast(lng: number, lat: number, _timezone = 'Asia/Bangkok', hoursAhead = 240): Promise<TempForecastHour[]> {
  const cacheKey = `openmeteo/ecmwf-temp/${lat.toFixed(3)},${lng.toFixed(3)}/${hoursAhead}`
  return cachedFetch(cacheKey, async () => {
    const days = Math.min(10, Math.max(2, Math.ceil((hoursAhead + 12) / 24)))
    const url =
      'https://api.open-meteo.com/v1/forecast' +
      `?latitude=${lat}&longitude=${lng}` +
      '&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code' +
      `&forecast_days=${days}` +
      '&models=ecmwf_ifs04' +
      // UTC so hourly.time strings align with Date.toISOString() below.
      '&timezone=UTC'
    // Fallback: ECMWF may not cover all lat/lng — retry without model spec
    const d = await openMeteo(url).catch(() => openMeteo(url.replace('&models=ecmwf_ifs04', ''))) as { hourly: Record<string, unknown> }
    const times   = d.hourly.time as string[]
    const temps   = (d.hourly.temperature_2m as (number | null)[]).map((v) => v == null ? null : Math.round(v * 10) / 10)
    const rainPct = (d.hourly.precipitation_probability as (number | null)[] | undefined) ?? []
    const cur = new Date().toISOString().slice(0, 13)
    const found = times.findIndex((t) => t.startsWith(cur))
    const from = found >= 0 ? found : 0
    return times.slice(from, from + hoursAhead).map((time, i) => ({
      time,
      temp:        temps[from + i] ?? null,
      rainChance:  rainPct[from + i] ?? null,
    }))
  }, TTL)
}
