/**
 * Bangkok canal gauges, from the city's own drainage department.
 *
 * The city's verdict is carried through, never worked out here. ThaiWater
 * republishes the same readings, but compared gauge by gauge on 24 Dec 2026 it
 * held out-of-date warning levels for over half of them: it would have missed
 * the alert at Khlong Wat Sai and raised a false one at Khlong Khun Sakon.
 *
 * Levels are metres above mean sea level. Many canals are kept below zero, so
 * "percent of bank" means nothing here.
 *
 *   total = normal + alert + critical + silent
 */
import { cachedFetch } from '../lib/cached-fetch'
import { timeoutSignal } from '../lib/request-timeout'

export type CanalStatus = 'normal' | 'alert' | 'critical' | 'silent'

export interface CanalGauge {
  id: string
  name: string
  nameTH: string
  lat: number
  lng: number
  /** Metres above mean sea level; null when the gauge is silent. */
  level: number | null
  warning: number | null
  critical: number | null
  status: CanalStatus
  readAt: number
}

const PROXY = import.meta.env?.VITE_PROXY_URL as string | undefined
/** The gauges report every five minutes. Past an hour, a reading is history. */
const QUIET_MS = 60 * 60_000
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > -90 ? v : null)

/** A reading ages after it is fetched, so this runs on every use, not once. */
export const asOf = (gauges: CanalGauge[], now = Date.now()): CanalGauge[] => gauges.map((g) =>
  (now - g.readAt < QUIET_MS && g.readAt - now < 15 * 60_000 ? g : { ...g, status: 'silent', level: null }))

export function parseCanals(rows: unknown, now = Date.now()): CanalGauge[] {
  if (!Array.isArray(rows)) throw new Error('Canal feed: not a list')
  const gauges = (rows as Record<string, unknown>[]).flatMap((r): CanalGauge[] => {
    const lat = num(r.latitude), lng = num(r.longitude)
    if (!r.water_code || lat === null || lng === null || lat < 13 || lat > 15 || lng < 100 || lng > 102) return []
    const readAt = Date.parse(String(r.site_timestampEN).replace(/\//g, '-').replace(' ', 'T') + ':00+07:00')
    const level = num(r.wl_in)
    const said = ({ Normal: 'normal', Alert: 'alert', Critical: 'critical' } as const)[String(r.txtStatus_en)]
    const heard = !!said && level !== null
    return [{
      id: String(r.water_code),
      name: String(r.water_shortname_en || r.water_name_en || r.water_code),
      nameTH: String(r.water_shortname || r.water_name || ''),
      lat, lng,
      level: heard ? level : null,
      warning: num(r.warning), critical: num(r.critical),
      status: heard ? said : 'silent',
      readAt,
    }]
  })
  if (gauges.length === 0) throw new Error('Canal feed: no gauges')
  return asOf(gauges, now)
}

export interface CanalSummary { total: number; reporting: number; alert: number; critical: number; worst: CanalGauge | null }

/** Null when too few gauges answer to call the city calm: that is a gap. */
export function summariseCanals(gauges: CanalGauge[]): CanalSummary | null {
  const heard = gauges.filter((g) => g.status !== 'silent')
  const over = (g: CanalGauge) => (g.critical === null || g.level === null ? -Infinity : g.level - g.critical)
  const flagged = heard.filter((g) => g.status !== 'normal')
    .sort((a, b) => Number(b.status === 'critical') - Number(a.status === 'critical') || over(b) - over(a))
  // Too few answers cannot say all is well, but a warning is a warning: gauges
  // fail in storms. ponytail: three in four is a judgement; nine in ten is normal.
  if (!flagged.length && heard.length < gauges.length * 0.75 || !heard.length) return null
  return {
    total: gauges.length, reporting: heard.length,
    alert: flagged.filter((g) => g.status === 'alert').length,
    critical: flagged.filter((g) => g.status === 'critical').length,
    worst: flagged[0] ?? null,
  }
}

export async function fetchCanals(proxy = PROXY): Promise<CanalGauge[]> {
  return asOf(await cachedFetch('bma/canals', async () => {
    if (!proxy) throw new Error('Canal feed needs the proxy')
    const res = await fetch(`${proxy}/bma-canals`, { signal: timeoutSignal(15_000) })
    if (!res.ok) throw new Error(`Canal feed ${res.status}`)
    return parseCanals(await res.json())
  }, 5 * 60_000, QUIET_MS))
}

export const CANAL_COLOR: Record<CanalStatus, string> = { normal: '#8bc34a', alert: '#fb8c00', critical: '#e53935', silent: '#9e9e9e' }

export function canalGeoJSON(gauges: CanalGauge[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: gauges.map((g) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [g.lng, g.lat] },
      properties: { ...g, color: CANAL_COLOR[g.status] },
    })),
  }
}
