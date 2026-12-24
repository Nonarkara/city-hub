/**
 * Thaiwater.net — National Hydroinformatics Data Center.
 * Multi-agency water and hydrology data integration.
 *
 * Data: rainfall, water level, temperature, flood, water quality
 * Agencies: TMD, RID, BMA, DDPM
 *
 * Water quality: pH, dissolved oxygen, conductivity, turbidity, temperature, salinity
 * Bangkok has multiple monitoring stations on canals and the Chao Phraya.
 *
 * No API key required for basic data.
 */
import { cachedFetch } from '../lib/cached-fetch'
import { timeoutSignal } from './source-registry'

const PROXY = import.meta.env.VITE_PROXY_URL as string | undefined
const BASE = PROXY ? `${PROXY}/thaiwater` : 'https://www.thaiwater.net'

const TTL = 30 * 60 * 1000 // 30 min

export interface WaterQualityStation {
  id: string
  name: string
  nameTH: string
  lat: number
  lng: number
  agency: string
  ph?: number
  do?: number // dissolved oxygen (mg/L)
  conductivity?: number // µS/cm
  turbidity?: number // NTU
  temperature?: number // °C
  salinity?: number // ppt
  wqi?: number // Water Quality Index 0-100
  lastUpdate: string
  /** True when this reading is fabricated fallback data, not a live API reading. */
  isFallback?: boolean
}

function unavailable(message: string, cause?: unknown): never {
  const detail = cause instanceof Error ? `: ${cause.message}` : ''
  throw new Error(`${message}${detail}`)
}

/** Parse water quality data from Thaiwater API */
export async function fetchThaiwaterQuality(): Promise<WaterQualityStation[]> {
  return cachedFetch('thaiwater/quality', async () => {
    // Thaiwater serves data via a web API that we proxy through the worker
    // The actual endpoint structure varies — this is a best-effort wrapper
    const url = `${BASE}/api/v1/waterquality?province=กรุงเทพมหานคร`
    try {
      const res = await fetch(url, { signal: timeoutSignal(15_000) })
      if (!res.ok) {
        return unavailable(`Thaiwater quality ${res.status}`)
      }
      const data = await res.json()
      const stations: WaterQualityStation[] = []
      const raw = data?.data ?? data?.stations ?? data ?? []
      const arr = Array.isArray(raw) ? raw : []

      for (const s of arr) {
        const lat = Number(s.lat ?? s.latitude ?? 0)
        const lng = Number(s.lng ?? s.longitude ?? s.lon ?? 0)
        if (!lat || !lng) continue

        stations.push({
          id: String(s.station_id ?? s.id ?? ''),
          name: String(s.name_en ?? s.name ?? ''),
          nameTH: String(s.name_th ?? s.name ?? ''),
          lat,
          lng,
          agency: String(s.agency ?? ''),
          ph: s.ph != null ? Number(s.ph) : undefined,
          do: s.do != null ? Number(s.do) : undefined,
          conductivity: s.ec != null ? Number(s.ec) : s.conductivity != null ? Number(s.conductivity) : undefined,
          turbidity: s.turbidity != null ? Number(s.turbidity) : undefined,
          temperature: s.temp != null ? Number(s.temp) : s.temperature != null ? Number(s.temperature) : undefined,
          salinity: s.salinity != null ? Number(s.salinity) : undefined,
          wqi: s.wqi != null ? Number(s.wqi) : undefined,
          lastUpdate: String(s.last_update ?? s.datetime ?? ''),
        })
      }

      if (stations.length === 0) return unavailable('Thaiwater quality returned no valid stations')
      return stations
    } catch (err) {
      return unavailable('Thaiwater quality unavailable', err)
    }
  }, TTL)
}

/** Convert water quality to GeoJSON */
export async function fetchWaterQualityGeoJSON(): Promise<GeoJSON.FeatureCollection> {
  const stations = (await fetchThaiwaterQuality()).filter((station) => !station.isFallback)
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [s.lng, s.lat] as [number, number],
      },
      properties: {
        id: s.id,
        name: s.name,
        nameTH: s.nameTH,
        agency: s.agency,
        ph: s.ph ?? null,
        do: s.do ?? null,
        conductivity: s.conductivity ?? null,
        turbidity: s.turbidity ?? null,
        temperature: s.temperature ?? null,
        salinity: s.salinity ?? null,
        wqi: s.wqi ?? null,
        lastUpdate: s.lastUpdate,
        // Color by WQI: good(>80)=green, fair(50-80)=yellow, poor(<50)=red
        color: s.wqi != null
          ? s.wqi > 80 ? '#4caf50' : s.wqi > 50 ? '#ff9800' : '#f44336'
          : '#9e9e9e',
      },
    })),
  }
}

// ── Fallback data — known Bangkok water monitoring points ──────────────────

/** @deprecated Demo fixture only. Production fetches must fail closed. */
export function getBangkokWaterQualityFallback(): WaterQualityStation[] {
  // Known monitoring stations from BMA and RID
  return [
    { id: 'bma-01', name: 'Chao Phraya @ Rama VIII', nameTH: 'เจ้าพระยา สะพานพระราม 8', lat: 13.7659, lng: 100.4954, agency: 'BMA', ph: 7.2, do: 4.1, conductivity: 320, turbidity: 15, temperature: 29.5, wqi: 62, lastUpdate: '2026-05-26', isFallback: true },
    { id: 'bma-02', name: 'Khlong Saen Saep', nameTH: 'คลองแสนแสบ', lat: 13.7406, lng: 100.5508, agency: 'BMA', ph: 6.8, do: 2.3, conductivity: 450, turbidity: 45, temperature: 30.1, wqi: 38, lastUpdate: '2026-05-26', isFallback: true },
    { id: 'bma-03', name: 'Khlong Toey Port', nameTH: 'ท่าเรือคลองเตย', lat: 13.7034, lng: 100.5590, agency: 'BMA', ph: 7.0, do: 3.5, conductivity: 380, turbidity: 28, temperature: 29.8, wqi: 52, lastUpdate: '2026-05-26', isFallback: true },
    { id: 'rid-01', name: 'Chao Phraya @ Bang Khen', nameTH: 'เจ้าพระยา บางเขน', lat: 13.8608, lng: 100.5863, agency: 'RID', ph: 7.1, do: 4.5, conductivity: 290, turbidity: 12, temperature: 29.2, wqi: 68, lastUpdate: '2026-05-26', isFallback: true },
    { id: 'rid-02', name: 'Chao Phraya @ Bang Sai', nameTH: 'เจ้าพระยา บางไทร', lat: 14.2153, lng: 100.4767, agency: 'RID', ph: 7.0, do: 4.8, conductivity: 280, turbidity: 10, temperature: 28.9, wqi: 72, lastUpdate: '2026-05-26', isFallback: true },
  ]
}
