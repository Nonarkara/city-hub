/**
 * What is over the city's region now: rain radar, geostationary cloud, haze.
 * Each frame carries the time the source says it was taken. No frame, no
 * picture: a blank map here would read as a clear sky.
 */
import { cachedFetch } from '../lib/cached-fetch'
import { timeoutSignal } from '../lib/request-timeout'

export type Sky = 'rain' | 'cloud' | 'haze'
export interface SkyFrame { tiles: string; maxzoom: number; time: string; opacity: number; credit: string; name: string }

/** Metres a pixel: a map then spans a few thousand kilometres. Closer in, one
 *  satellite pixel would fill the whole square. */
export const SKY_MPP = 3000

export const SKIES: Array<{ id: Sky; label: string; reading: string }> = [
  { id: 'rain', label: 'Rain radar', reading: 'Blue is light rain, red is heavy. Blank can mean no radar there, not dry.' },
  { id: 'cloud', label: 'Cloud', reading: 'Infrared, so it works at night. Brighter is colder and higher cloud.' },
  { id: 'haze', label: 'Haze', reading: 'Aerosol seen from orbit, once a day. Gaps are cloud or no pass, not clean air.' },
]

/** Which geostationary satellite looks at this longitude. NASA publishes none
 *  over Europe, Africa or the Middle East. */
export function cloudSatellite(lng: number): { layer: string; name: string } | null {
  if (lng >= 70 || lng <= -160) return { layer: 'Himawari_AHI_Band13_Clean_Infrared', name: 'Himawari-9' }
  if (lng < -105) return { layer: 'GOES-West_ABI_Band13_Clean_Infrared', name: 'GOES-West' }
  if (lng <= -25) return { layer: 'GOES-East_ABI_Band13_Clean_Infrared', name: 'GOES-East' }
  return null
}

const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best'

/** Ask NASA which time its latest tile is, then draw exactly that time. */
async function latest(layer: string): Promise<{ tiles: string; time: string }> {
  return cachedFetch(`sky/${layer}`, async () => {
    const path = (time: string, z: string) => `${GIBS}/${layer}/default/${time}/GoogleMapsCompatible_Level6/${z}.png`
    const res = await fetch(path('default', '2/1/2'), { signal: timeoutSignal(20_000) })
    const time = res.headers.get('layer-time-actual')
    if (!res.ok || !time) throw new Error(`GIBS ${res.status}`)
    return { tiles: path(time, '{z}/{y}/{x}'), time }
  }, 10 * 60_000)
}

/** Null: nothing covers this place. A throw: the source did not answer. */
export async function fetchSky(sky: Sky, lng: number): Promise<SkyFrame | null> {
  if (sky === 'rain') {
    const frame = await cachedFetch('sky/rain', async () => {
      const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: timeoutSignal(15_000) })
      if (!res.ok) throw new Error(`RainViewer ${res.status}`)
      const data = await res.json() as { host: string; radar?: { past?: { time: number; path: string }[] } }
      const past = data.radar?.past ?? []
      const last = past[past.length - 1]
      if (!last) throw new Error('RainViewer has no frame')
      return { tiles: `${data.host}${last.path}/256/{z}/{x}/{y}/2/1_1.png`, time: new Date(last.time * 1000).toISOString() }
    }, 5 * 60_000)
    return { ...frame, maxzoom: 7, opacity: 0.75, credit: '© RainViewer', name: 'Rain radar' }
  }
  if (sky === 'haze') return { ...await latest('MODIS_Combined_Value_Added_AOD'), maxzoom: 6, opacity: 0.8, credit: 'NASA GIBS · MODIS', name: 'MODIS aerosol' }
  const satellite = cloudSatellite(lng)
  return satellite && { ...await latest(satellite.layer), maxzoom: 6, opacity: 0.7, credit: 'NASA GIBS', name: `${satellite.name} infrared` }
}
