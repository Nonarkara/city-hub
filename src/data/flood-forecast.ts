/**
 * GloFAS / Open-Meteo Flood API — river discharge forecast.
 *
 * GloFAS v4 is the Copernicus Global Flood Awareness System, produced by
 * ECMWF. It provides global river discharge forecasts at 5 km resolution,
 * up to 46 days deterministic + 46-day ensemble extension.
 *
 * Open-Meteo wraps GloFAS v4 with a free, no-auth REST API:
 *   https://flood-api.open-meteo.com/v1/flood?latitude=13.75&longitude=100.50
 *   &daily=river_discharge&forecast_days=46&ensemble=true
 *
 * For Bangkok / Chao Phraya at Nakhon Sawan gauge (15.7°N, 100.0°E):
 * - Discharge > 2,000 m³/s at Nakhon Sawan = elevated Bangkok risk
 * - Discharge > 3,500 m³/s at Nakhon Sawan = significant flood risk
 * - Discharge > 5,000 m³/s = 2011-level major flood territory
 * - Transit time: 3–3.5 days from Nakhon Sawan to Bangkok (139 km, Ping/Wang confluence)
 *
 * Source: Near real-time flood forecasting for Chao Phraya, ScienceDirect 2024
 */
import { cachedFetch } from '../lib/cached-fetch'
import { timeoutSignal } from './source-registry'

const TTL = 3 * 60 * 60_000  // 3 hours — GloFAS updates 4× daily

export interface FloodForecastDay {
  date:         string    // YYYY-MM-DD
  discharge:    number    // m³/s
  risk:         'low' | 'watch' | 'warning' | 'emergency'
  bangkokETA?:  string    // date Bangkok would be affected (discharge + 3.5 days)
}

export interface FloodForecast {
  gauge:         string
  lat:           number
  lng:           number
  days:          FloodForecastDay[]
  peakDischarge: number | null   // null when the API returned no finite discharge values
  peakDate:      string | null
  currentDischarge: number
  trend:         'rising' | 'falling' | 'stable'
}

function dischargeToRisk(m3s: number): FloodForecastDay['risk'] {
  if (m3s >= 5000) return 'emergency'
  if (m3s >= 3500) return 'warning'
  if (m3s >= 2000) return 'watch'
  return 'low'
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + n)
  return d.toISOString().split('T')[0]
}

/**
 * Fetch Chao Phraya river discharge forecast.
 * Read at Nakhon Sawan, the usual upstream indicator for Bangkok.
 *
 * The coordinates pick a 5 km model cell, and only a few cells carry the main
 * river. 15.7, 100.0 did not: it read 7 m³/s, and 116 at the height of the 2011
 * flood, so it would have said "low risk" for ever. This cell was checked on
 * 23 December 2026: 2011 peaks at 6,729 on 5 October, 2015 (dry) at 3,082, 2021
 * at 4,644. It is a model and runs high next to the gauge, so it errs towards
 * warning.
 */
const RIVER_CELL = { lat: 15.675, lng: 100.075 }

export async function fetchChaoPrayaForecast(days = 30): Promise<FloodForecast> {
  return cachedFetch(`glofas/chao-phraya/${days}`, async () => {
    const url =
      `https://flood-api.open-meteo.com/v1/flood` +
      `?latitude=${RIVER_CELL.lat}&longitude=${RIVER_CELL.lng}` +
      `&daily=river_discharge` +
      `&forecast_days=${Math.min(46, days)}`
    const res = await fetch(url, { signal: timeoutSignal(15_000) })
    if (!res.ok) throw new Error(`GloFAS ${res.status}`)
    const data = await res.json() as {
      daily: { time: string[]; river_discharge: (number | null)[] }
    }

    // A day without a value is left out. It is not a day of zero flow, which
    // would have been drawn as low risk.
    const known     = data.daily.time.flatMap((date, i) => {
      const q = data.daily.river_discharge[i]
      return q == null ? [] : [{ date, q }]
    })
    if (!known.length) throw new Error('GloFAS returned no discharge')
    const times     = known.map((d) => d.date)
    const discharge = known.map((d) => d.q)

    const forecastDays: FloodForecastDay[] = times.map((date, i) => {
      const q    = discharge[i]
      const risk = dischargeToRisk(q)
      return {
        date,
        discharge: Math.round(q),
        risk,
        // Bangkok affected 3.5 days after upstream Nakhon Sawan
        bangkokETA: risk !== 'low' ? addDays(date, 4) : undefined,
      }
    })

    const validQ  = discharge.filter((q) => q > 0)
    // Guard: Math.max(...[]) is -Infinity — when nothing is finite, report null peaks
    const hasQ    = validQ.length > 0
    const peak    = hasQ ? Math.max(...validQ) : null
    const peakIdx = peak !== null ? discharge.findIndex((q) => q === peak) : -1

    const first3  = validQ.slice(0, 3)
    const last3   = validQ.slice(-3)
    const avgFirst = first3.reduce((s, v) => s + v, 0) / Math.max(1, first3.length)
    const avgLast  = last3.reduce((s, v) => s + v, 0) / Math.max(1, last3.length)
    const trend: FloodForecast['trend'] =
      !hasQ                     ? 'stable'  :
      avgLast > avgFirst * 1.15 ? 'rising'  :
      avgLast < avgFirst * 0.85 ? 'falling' : 'stable'

    return {
      gauge:            'Nakhon Sawan, model',
      lat:              RIVER_CELL.lat,
      lng:              RIVER_CELL.lng,
      days:             forecastDays,
      peakDischarge:    peak !== null ? Math.round(peak) : null,
      peakDate:         peakIdx >= 0 ? times[peakIdx] : null,
      currentDischarge: Math.round(validQ[0] ?? 0),
      trend,
    }
  }, TTL)
}
