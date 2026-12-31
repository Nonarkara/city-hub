/** /embed?at=LAT,LNG&name=…: one city's views inside someone else's page.
 *  The other parameters are the hub's own (view, over, 3d, el, min, hour, flow),
 *  plus lang=th|zh (lib/embed-words.ts). */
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

/** Null without a usable point: no city is guessed from a name. */
export function parseEmbed(search: string) {
  const p = new URLSearchParams(search)
  const [lat, lng, ...rest] = (p.get('at') ?? '').split(',').map((v) => (v.trim() ? Number(v) : NaN))
  if (rest.length || !(Math.abs(lat) <= 80) || !(Math.abs(lng) <= 180)) return null
  const city: CityConfig = {
    id: 'embed',
    name: p.get('name')?.trim().slice(0, 60) || `${lat.toFixed(3)}, ${lng.toFixed(3)}`,
    center: [lng, lat],
    ...(p.get('side') === String(CLUSTER_SIDE_M) && { side: CLUSTER_SIDE_M, place: CLUSTERS.find((c) => c.center[0] === lng && c.center[1] === lat)?.place }),
    zoom: 14,
    bbox: [lng - 0.02, lat - 0.02, lng + 0.02, lat + 0.02],
    // Sun and shade need the city's clock, which a point alone does not give.
    timezone: zone(p.get('tz')),
    country: '', countryName: '', hudClockLabel: '', gdeltQuery: '', climate: '', distinctiveness: '',
    tier: 'lite', kpis: [], availableLayers: [], area_km2: 0, populationMillions: 0,
  }
  const view = parseShareView(search, [])
  const ground = view.ground === 'shade' && !city.timezone ? null : view.ground
  // sat=0: no satellite picture at all, for pages its owner's terms do not cover.
  const sat = p.get('sat') !== '0'
  return { city, sat, links: p.has('link') ? parseLinks(p.get('link')) : null, view: { ...view, ground: sat ? ground : ground ?? 'figure' as const, over: p.has('link') ? 'move' as const : view.over } }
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
