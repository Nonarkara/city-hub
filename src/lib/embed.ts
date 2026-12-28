/** /embed?at=LAT,LNG&name=…: one city's views inside someone else's page.
 *  The other parameters are the hub's own (view, over, 3d, el, min, hour, flow),
 *  plus lang=th|zh (lib/embed-words.ts). */
import { SITE } from '../config/site'
import type { CityConfig } from '../config/cities'
import { parseShareView } from './shareable-view'

export const isEmbed = (path: string) => /^\/embed(\.html)?\/?$/.test(path)

const zone = (tz: string | null) => {
  if (!tz) return ''
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz } catch { return '' }
}

/** Null without a usable point: no city is guessed from a name. */
export function parseEmbed(search: string) {
  const p = new URLSearchParams(search)
  const [lat, lng, ...rest] = (p.get('at') ?? '').split(',').map((v) => (v.trim() ? Number(v) : NaN))
  if (rest.length || !(Math.abs(lat) <= 80) || !(Math.abs(lng) <= 180)) return null
  const city: CityConfig = {
    id: 'embed',
    name: p.get('name')?.trim().slice(0, 60) || `${lat.toFixed(3)}, ${lng.toFixed(3)}`,
    center: [lng, lat],
    zoom: 14,
    bbox: [lng - 0.02, lat - 0.02, lng + 0.02, lat + 0.02],
    // Sun and shade need the city's clock, which a point alone does not give.
    timezone: zone(p.get('tz')),
    country: '', countryName: '', hudClockLabel: '', gdeltQuery: '', climate: '', distinctiveness: '',
    tier: 'lite', kpis: [], availableLayers: [], area_km2: 0, populationMillions: 0,
  }
  const view = parseShareView(search, [])
  return { city, view: { ...view, ground: view.ground === 'shade' && !city.timezone ? null : view.ground } }
}

/** The line someone pastes into their own page to show this city as it is now. */
export function embedCode(city: Pick<CityConfig, 'name' | 'center' | 'timezone'>, view: { ground: string | null; over: string | null; is3d: boolean; flow: string; min: number; hour: number; el: string | null; lang?: string }) {
  const q = new URLSearchParams({ at: `${city.center[1]},${city.center[0]}`, name: city.name })
  if (city.timezone) q.set('tz', city.timezone)
  if (view.ground) q.set('view', view.ground)
  if (view.over) q.set('over', view.over)
  // Each layer's own setting travels only with its layer.
  if (view.over === 'move') q.set('min', String(view.min))
  if (view.over === 'syntax') q.set('flow', view.flow)
  if (view.over === 'image' && view.el) q.set('el', view.el)
  if (view.ground === 'shade') q.set('hour', String(view.hour))
  if (view.is3d) q.set('3d', '1')
  if (view.lang && view.lang !== 'en') q.set('lang', view.lang)
  const title = city.name.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<iframe src="${SITE.url}/embed?${q}" title="${title}: Dr Non's Cityhub™" width="100%" height="520" loading="lazy"></iframe>`
}
