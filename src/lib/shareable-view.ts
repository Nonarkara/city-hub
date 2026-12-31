/**
 * Pure URL serialization & parsing helpers for shareable City Hub views.
 *
 * Keeps URLs compact and backward-compatible:
 * - Default Compare mode omits `mode=`
 * - Default 2-pane `[activeCity, kranj || bangkok]` omits `cities=`
 * - `view=` is the ground and `over=` what is drawn on it; links from before
 *   there were two (`view=move`, `view=image`) still open what they showed
 * - All five Lynch elements at once (`all`) omits `el=`
 * - Default Movement window (`10`) omits `min=`
 * - Default Shade hour (`15`) omits `hour=`
 */
import type { BasemapId } from '../config/cities'
import { WEATHERS, type WeatherChoice } from './weather-fx'

import type { Sky } from '../data/sky'
import type { CityElement } from '../data/city-image'
import type { Flow, Ground, Structure } from './form-layers'

export type ShareCityElement = CityElement | 'all'

export const KNOWN_OVERLAYS = new Set(['quakes', 'radar', 'night', 'heat', 'green', 'haze'])
const GROUNDS = new Set<Ground>(['figure', 'green', 'shade'])
const STRUCTURES = new Set<Structure>(['move', 'syntax', 'image'])
export const VALID_ELEMENTS = new Set<ShareCityElement>(['all', 'paths', 'edges', 'districts', 'nodes', 'landmarks'])

export interface ParsedShareView {
  cityKey: string | null
  lens: BasemapId | null
  date: string | null
  overlays: string[]
  globe: boolean
  mode: 'compare' | 'cockpit'
  ground: Ground | null
  over: Structure | null
  flow: Flow
  el: ShareCityElement
  min: number
  hour: number
  weather: WeatherChoice
  is3d: boolean
  sky: Sky | null
  cities: string[]
  contours: boolean
}

export interface SerializedShareView {
  cityId: string
  basemap: BasemapId
  date: string
  overlays: Set<string> | string[]
  globeView: boolean
  splitOpen: boolean
  compareGround: Ground | null
  compareOver: Structure | null
  compareFlow: Flow
  compareElement: ShareCityElement
  compareMinutes: number
  compareHour: number
  compareWeather: WeatherChoice
  compare3d: boolean
  compareSky?: Sky | null
  comparePaneCities: string[]
  compareContours?: boolean
}

export function defaultSecondCityId(primaryCityId: string): string {
  return primaryCityId !== 'kranj' ? 'kranj' : 'bangkok'
}

export function parseShareView(
  search: string,
  validBasemaps: readonly string[],
  validCityIds?: readonly string[],
): ParsedShareView {
  const p = new URLSearchParams(search)
  const rawCity = p.get('city')
  const rawLens = p.get('lens')
  const rawDate = p.get('date')
  const rawOverlays = p.get('overlays')
  const rawMode = p.get('mode')
  const rawView = p.get('view')
  const rawEl = p.get('el')
  const rawMin = p.get('min')
  const rawCities = p.get('cities')

  const overlays = rawOverlays
    ? rawOverlays.split(',').map((s) => s.trim()).filter((id) => KNOWN_OVERLAYS.has(id))
    : []

  const lens = rawLens && validBasemaps.includes(rawLens) ? (rawLens as BasemapId) : null
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null
  const mode = rawMode === 'cockpit' ? 'cockpit' : 'compare'
  const structure = (v: string | null) => (STRUCTURES.has(v as Structure) ? (v as Structure) : null)
  const over = structure(p.get('over')) ?? structure(rawView)
  const ground = GROUNDS.has(rawView as Ground) ? (rawView as Ground) : rawView === 'move' ? 'figure' : null
  const el = rawEl && VALID_ELEMENTS.has(rawEl as ShareCityElement)
    ? (rawEl as ShareCityElement)
    : rawView === 'image' ? 'paths' : 'all'

  let min = 10
  if (rawMin && /^\d+$/.test(rawMin)) {
    const parsed = Number(rawMin)
    if (Number.isFinite(parsed)) min = Math.max(1, Math.min(12, parsed))
  }

  const rawHour = p.get('hour')
  const hour = rawHour && /^\d{1,2}$/.test(rawHour) ? Math.max(7, Math.min(18, Number(rawHour))) : 15

  const citySet = validCityIds ? new Set(validCityIds) : null
  const cities = rawCities
    ? rawCities
      .split(',')
      .map((s) => s.trim())
      .filter((id) => id.length > 0 && (!citySet || citySet.has(id)))
      .slice(0, 8)
    : []

  return {
    cityKey: rawCity ? rawCity.trim() : null,
    lens,
    date,
    overlays,
    globe: p.get('globe') === '1',
    mode,
    ground,
    over,
    flow: p.get('flow') === 'to' ? 'to' : 'through',
    el,
    min,
    hour,
    sky: (['rain', 'cloud', 'haze'] as const).find((k) => k === p.get('sky')) ?? null,
    weather: ['live', ...WEATHERS].includes(p.get('wx') ?? '') ? (p.get('wx') as WeatherChoice) : 'off',
    is3d: p.get('3d') === '1',
    cities,
    contours: p.get('contours') === '1',
  }
}

export function serializeShareView(state: SerializedShareView): string {
  const p = new URLSearchParams()
  p.set('city', state.cityId)
  p.set('lens', state.basemap)
  if (state.date) p.set('date', state.date)
  const overlayList = Array.isArray(state.overlays) ? state.overlays : [...state.overlays]
  if (overlayList.length) p.set('overlays', overlayList.join(','))
  if (state.globeView) p.set('globe', '1')

  if (!state.splitOpen) {
    p.set('mode', 'cockpit')
  } else {
    if (state.compareGround) p.set('view', state.compareGround)
    if (state.compareOver) p.set('over', state.compareOver)
    if (state.compareOver === 'image' && state.compareElement !== 'all') p.set('el', state.compareElement)
    if (state.compareOver === 'syntax' && state.compareFlow === 'to') p.set('flow', 'to')
    if (state.compareGround === 'shade' && state.compareHour !== 15) p.set('hour', String(state.compareHour))
    if (state.compareOver === 'move' && state.compareMinutes !== 10) {
      p.set('min', String(Math.max(1, Math.min(12, Math.round(state.compareMinutes)))))
    }
    if (state.compare3d) p.set('3d', '1')
    if (state.compareContours) p.set('contours', '1')
    if (state.compareSky) p.set('sky', state.compareSky)
    if (state.compare3d && state.compareWeather !== 'off') p.set('wx', state.compareWeather)

    const paneCities = state.comparePaneCities
    const isDefaultPair =
      paneCities.length === 2 &&
      paneCities[0] === state.cityId &&
      paneCities[1] === defaultSecondCityId(state.cityId)
    if (paneCities.length >= 2 && !isDefaultPair) {
      p.set('cities', paneCities.slice(0, 8).join(','))
    }
  }

  return p.toString()
}
