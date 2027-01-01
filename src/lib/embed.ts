/** /embed?at=LAT,LNG&name=…: one city's views inside someone else's page.
 *  The other parameters are the hub's own (view, over, 3d, el, min, hour, flow),
 *  plus lang=th|zh (lib/embed-words.ts).
 *  Up to four cities side by side: repeat at=, name= and tz=, in the same order. */
import { SITE } from '../config/site'
import type { CityConfig } from '../config/cities'
import { parseShareView } from './shareable-view'
import { CLUSTERS, CLUSTER_SIDE_M } from '../config/clusters'
import type { Link } from '../data/city-walk'

/** Longer than this is a road scheme, not a missing link. */
export const LINK_MAX_M = 1000
export const MOST_LINKS = 5

export const metresApart = ([[x1, y1], [x2, y2]]: Link) => Math.hypot((x2 - x1) * Math.cos((y1 * Math.PI) / 180), y2 - y1) * 111_320
export const linkFits = (link: Link) => metresApart(link) <= LINK_MAX_M && metresApart(link) > 1

/** link=lat,lng,lat,lng;… : streets somebody imagines. What does not parse is left out. */
export function parseLinks(text: string | null): Link[] {
  return (text ?? '').split(';').slice(0, MOST_LINKS).flatMap((one) => {
    const v = one.split(',').map((x) => (x.trim() ? Number(x) : NaN))
    if (v.length !== 4 || !v.every(Number.isFinite)) return []
    const link: Link = [[v[1], v[0]], [v[3], v[2]]]
    return linkFits(link) ? [link] : []
  })
}

export const isEmbed = (path: string) => /^\/embed(\.html)?\/?$/.test(path)

const zone = (tz: string | null) => {
  if (!tz) return ''
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz } catch { return '' }
}

export const MOST_CITIES = 4

/** With several cities, a list of names or clocks that is not one for each says nothing: the wrong city must never get one. */
const nth = (p: URLSearchParams, key: string, i: number) => {
  const all = p.getAll(key), cities = p.getAll('at').length
  return cities === 1 || all.length === cities ? all[i] : undefined
}

function embedCity(p: URLSearchParams, i: number): CityConfig | null {
  const [lat, lng, ...rest] = (p.getAll('at')[i] ?? '').split(',').map((v) => (v.trim() ? Number(v) : NaN))
  if (rest.length || !(Math.abs(lat) <= 80) || !(Math.abs(lng) <= 180)) return null
  return {
    id: i ? `embed-${i + 1}` : 'embed',
    name: nth(p, 'name', i)?.trim().slice(0, 60) || `${lat.toFixed(3)}, ${lng.toFixed(3)}`,
    center: [lng, lat],
    ...(p.get('side') === String(CLUSTER_SIDE_M) && { side: CLUSTER_SIDE_M, place: CLUSTERS.find((c) => c.center[0] === lng && c.center[1] === lat)?.place }),
    zoom: 14,
    bbox: [lng - 0.02, lat - 0.02, lng + 0.02, lat + 0.02],
    // Sun and shade need the city's clock, which a point alone does not give.
    timezone: zone(nth(p, 'tz', i) ?? null),
    country: '', countryName: '', hudClockLabel: '', gdeltQuery: '', climate: '', distinctiveness: '',
    tier: 'lite', kpis: [], availableLayers: [], area_km2: 0, populationMillions: 0,
  }
}

/** Null without a usable point: no city is guessed from a name. */
export function parseEmbed(search: string) {
  const p = new URLSearchParams(search)
  const cities = p.getAll('at').slice(0, MOST_CITIES).map((_, i) => embedCity(p, i)).filter((c) => c !== null)
  const city = embedCity(p, 0)
  if (!city) return null
  const view = parseShareView(search, [])
  const ground = view.ground === 'shade' && !cities.every((c) => c.timezone) ? null : view.ground
  // sat=0: no satellite picture at all, for pages its owner's terms do not cover.
  const sat = p.get('sat') !== '0'
  // An imagined street belongs to one city.
  const links = p.has('link') && cities.length === 1 ? parseLinks(p.get('link')) : null
  return { city, cities, sat, links, view: { ...view, ground: sat ? ground : ground ?? 'figure' as const, over: links ? 'move' as const : view.over } }
}

/** Where this city opens as it is now. */
export function embedUrl(city: Pick<CityConfig, 'name' | 'center' | 'timezone' | 'side'>, view: { ground: string | null; over: string | null; is3d: boolean; flow: string; min: number; hour: number; el: string | null; lang?: string; sat?: boolean; links?: Link[] | null }) {
  const q = new URLSearchParams({ at: `${city.center[1]},${city.center[0]}`, name: city.name })
  if (city.timezone) q.set('tz', city.timezone)
  if (city.side) q.set('side', String(city.side))
  if (view.ground) q.set('view', view.ground)
  if (view.over) q.set('over', view.over)
  // Each layer's own setting travels only with its layer.
  if (view.over === 'move') q.set('min', String(view.min))
  if (view.over === 'syntax') q.set('flow', view.flow)
  if (view.over === 'image' && view.el) q.set('el', view.el)
  if (view.ground === 'shade') q.set('hour', String(view.hour))
  if (view.is3d) q.set('3d', '1')
  if (view.lang && view.lang !== 'en') q.set('lang', view.lang)
  if (view.sat === false) q.set('sat', '0')
  if (view.links) q.set('link', view.links.map((l) => l.map(([lng, lat]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join()).join(';'))
  return `${SITE.url}/embed?${q}`
}

/** The line someone pastes into their own page to show this city as it is now. */
export function embedCode(city: Parameters<typeof embedUrl>[0], view: Parameters<typeof embedUrl>[1]) {
  const title = city.name.replace(/[&"'<>]/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<iframe src="${embedUrl(city, view)}" title="${title}: Dr Non's Cityhub™" width="100%" height="520" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}
