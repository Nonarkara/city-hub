/**
 * Cross-ASEAN air-quality snapshot — current US AQI + PM2.5 for peer cities,
 * via Open-Meteo (zero auth). Used by the ASEAN strip to give regional
 * context: where does Bangkok sit relative to its peers right now?
 */
import { fetchAQI } from './openmeteo-aq'

export interface ASEANCity {
  id: string
  name: string
  country: string
  flag: string
  lat: number
  lng: number
}

export const ASEAN_PEERS: ASEANCity[] = [
  { id: 'bangkok',   name: 'BANGKOK',   country: 'TH', flag: '🇹🇭', lat: 13.7563, lng: 100.5018 },
  { id: 'singapore', name: 'SINGAPORE', country: 'SG', flag: '🇸🇬', lat: 1.2899,  lng: 103.8519 },
  { id: 'kl',        name: 'KUALA LUMPUR', country: 'MY', flag: '🇲🇾', lat: 3.1390,  lng: 101.6869 },
  { id: 'manila',    name: 'MANILA',    country: 'PH', flag: '🇵🇭', lat: 14.5995, lng: 120.9842 },
  { id: 'jakarta',   name: 'JAKARTA',   country: 'ID', flag: '🇮🇩', lat: -6.2088, lng: 106.8456 },
]

export interface CityAQI {
  city: ASEANCity
  usAqi: number
  pm25: number
}

async function fetchCityAQI(city: ASEANCity): Promise<CityAQI> {
  const { usAqi, pm25 } = await fetchAQI(city.lng, city.lat)
  return { city, usAqi, pm25 }
}

export async function fetchAllASEAN(): Promise<CityAQI[]> {
  // allSettled so one city's failure (with no stale cache) doesn't sink the rest
  const results = await Promise.allSettled(ASEAN_PEERS.map((c) => fetchCityAQI(c)))
  return results
    .filter((r): r is PromiseFulfilledResult<CityAQI> => r.status === 'fulfilled')
    .map((r) => r.value)
}
