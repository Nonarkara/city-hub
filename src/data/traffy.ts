/**
 * Traffy Fondue — Bangkok civic complaint data.
 * One endpoint: /share/teamchadchart/search, the latest reports, newest first.
 * The aggregated one (/teamchadchart-stat-api/geojson/v1) answered 404 when
 * checked on 23 December 2026. With it went the category of each report and the
 * citywide count of open ones.
 *
 * Proxied through Cloudflare Worker for CORS.
 */
import { cachedFetch } from '../lib/cached-fetch'
import { reportsToGeoJSON } from '../lib/traffy-points'
import { timeoutSignal } from './source-registry'

const PROXY = import.meta.env.VITE_PROXY_URL as string | undefined
const BASE = PROXY ? `${PROXY}/traffy` : 'https://publicapi.traffy.in.th'

const TTL_STATS = 5 * 60 * 1000
const TTL_GEOJSON = 5 * 60 * 1000

export interface TraffyTicket {
  ticket_id: string
  type: string | null
  description: string
  coords: [number, number] // [lng, lat]
  state: string
  address: string
  district: string
  timestamp: string
  photo_url?: string
  problem_type_fondue: string[]
  ai_summary?: string
  ai_sentiment?: number
}

export interface TraffyStats {
  total: number
  active: number // inprogress + start + follow + forward
  finished: number
  byType: Record<string, number>
}

/** The latest reports as GeoJSON for the map and the district counts. */
export async function fetchTraffyGeoJSON(limit = 500): Promise<GeoJSON.FeatureCollection> {
  return cachedFetch(`traffy/latest/${limit}`, async () => {
    const res = await fetch(`${BASE}/share/teamchadchart/search?offset=0&limit=${limit}`, { signal: timeoutSignal(15_000) })
    if (!res.ok) throw new Error(`Traffy ${res.status}`)
    const data = await res.json()
    if (!Array.isArray(data?.results)) throw new Error('Traffy: unexpected answer')
    return reportsToGeoJSON(data.results)
  }, TTL_GEOJSON)
}

/** Citywide open and finished counts. Traffy stopped publishing them, and the
 *  latest few hundred reports are nearly all open, so counting those would raise
 *  a "backlog" alarm every day. Callers show "no data". */
export async function fetchTraffyStats(): Promise<TraffyStats> {
  throw new Error('Traffy no longer publishes citywide totals')
}

/** Fetch recent flood-specific tickets for the alert panel */
export async function fetchTraffyFloods(limit = 50): Promise<TraffyTicket[]> {
  return cachedFetch('traffy/floods', async () => {
    const url = `${BASE}/share/teamchadchart/search?offset=0&limit=${limit}`
    const res = await fetch(url, { signal: timeoutSignal(15_000) })
    if (!res.ok) throw new Error(`Traffy ${res.status}`)
    const data = await res.json()
    if (!Array.isArray(data?.results)) throw new Error('Traffy: unexpected answer')
    const results = data.results as Array<Record<string, unknown>>

    return results
      .filter((r) => {
        const desc = String(r.description ?? '')
        const types = (r.problem_type_fondue as string[]) ?? []
        return types.includes('น้ำท่วม') || desc.includes('น้ำท่วม') || desc.includes(' flooding')
      })
      .map((r) => toTicket(r))
  }, TTL_STATS, 30 * 60_000)
}

function toTicket(r: Record<string, unknown>): TraffyTicket {
  const coords = (r.coords as string[]) ?? ['0', '0']
  const props = (r as Record<string, unknown>)
  const ai = (props.ai as Record<string, unknown>) ?? {}
  return {
    ticket_id: String(r.ticket_id ?? ''),
    type: (r.type as string) ?? null,
    description: String(r.description ?? ''),
    coords: [Number(coords[0]), Number(coords[1])] as [number, number],
    state: String(r.state ?? ''),
    address: String(r.address ?? ''),
    district: String(r.district ?? ''),
    timestamp: String(r.timestamp ?? ''),
    photo_url: (r.photo_url as string) || undefined,
    problem_type_fondue: (r.problem_type_fondue as string[]) ?? [],
    ai_summary: (ai.summary as string) || undefined,
    ai_sentiment: (ai.sentimental_percent as number) || undefined,
  }
}
