/**
 * Two things at once, one on the other: a ground (buildings, green, shade, or the
 * photo itself) and a structure read off it (walking reach, or space syntax).
 * A drawn ground is on paper and hides the photo; over the photo the structure
 * gets a dark veil and brighter ink. lib/layer-order.ts says what lies on what.
 */
import type { CanvasSource, DataDrivenPropertyValueSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { FORM_WINDOW_M, squareAround, type Cover, type FormBuildings, type FormGreen } from '../data/city-form'
import { HEIGHT_FILL } from './height-bands'
import { WALK_M_PER_MIN, type CityStops, type CityWalk } from '../data/city-walk'
import type { Track } from '../data/live-fleet'
import { castShade, type CityShade } from '../data/city-shade'
import type { CitySyntax } from './space-syntax'
import { arrange } from './layer-order'
import { PLACE_SOURCE, PLACE_NAMES } from './place-names'
import type { Sun } from './sun'

export type Ground = 'figure' | 'green' | 'shade'
/** What is read off the ground. Lynch's image of the city is lib/lynch-layers.ts. */
export type Structure = 'move' | 'syntax' | 'image'
/** The one whose numbers are shown: the structure if there is one. */
export type FormLens = Ground | 'move' | 'syntax'
/** Movement along a street, or to it. */
export type Flow = 'through' | 'to'
/** What surrounds the measured square on a drawn ground. */
export type Around = 'streets' | 'photo' | 'blank'

/** The city around the square: water, parks, roads and their names in the same
 *  printed ink, quiet enough that the square still wins. Drawn before the square
 *  is laid over it, so none of it can reach inside. */
function drawStreets(map: MapLibreMap) {
  map.addSource('form-around', PLACE_SOURCE)
  const source = 'form-around', width = (z12: number, z16: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 12, z12, 16, z16] as unknown as DataDrivenPropertyValueSpecification<number>
  const name = ['coalesce', ['get', 'name:en'], ['get', 'name:latin']] as unknown as string
  const major = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], true, false] as unknown as FilterSpecification
  map.addLayer({ id: 'ly-around-green', type: 'fill', source, 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false], paint: { 'fill-color': '#e2e7d8' } })
  map.addLayer({ id: 'ly-around-park', type: 'fill', source, 'source-layer': 'park', paint: { 'fill-color': '#e2e7d8' } })
  map.addLayer({ id: 'ly-around-water', type: 'fill', source, 'source-layer': 'water', paint: { 'fill-color': '#c9d8dd' } })
  map.addLayer({ id: 'ly-around-minor', type: 'line', source, 'source-layer': 'transportation', filter: ['match', ['get', 'class'], ['tertiary', 'minor', 'service'], true, false], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#c6c3b9', 'line-width': width(0.5, 3) } })
  map.addLayer({ id: 'ly-around-major', type: 'line', source, 'source-layer': 'transportation', filter: major, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9d9a90', 'line-width': width(1.2, 7) } })
  map.addLayer({ id: 'ly-around-rail', type: 'line', source, 'source-layer': 'transportation', filter: ['match', ['get', 'class'], ['rail', 'transit'], true, false], paint: { 'line-color': '#77756e', 'line-width': 1, 'line-dasharray': [4, 3] } })
  const lettering = { 'text-color': '#4a4943', 'text-halo-color': '#f5f5f0', 'text-halo-width': 1.4 }
  map.addLayer({ id: 'ly-around-road-names', type: 'symbol', source, 'source-layer': 'transportation_name', minzoom: 13, filter: major, layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'symbol-spacing': 420 }, paint: lettering })
  map.addLayer({ id: 'ly-around-place-names', type: 'symbol', source, 'source-layer': 'place', filter: ['match', ['get', 'class'], ['suburb', 'quarter', 'neighbourhood', 'village'], true, false], layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-max-width': 8 }, paint: lettering })
}

const AROUND = ['green', 'park', 'water', 'minor', 'major', 'rail', 'road-names', 'place-names'].map((k) => `ly-around-${k}`)

const LAYERS = [...AROUND, 'ly-form-window', 'ly-form-sheet', 'ly-form-water', 'ly-form-cover', 'ly-form-buildings', 'ly-form-shade', 'ly-form-roofs', 'ly-form-rails', 'ly-form-syntax', 'ly-form-streets', 'ly-form-gain', 'ly-form-ring', 'ly-form-link', 'ly-form-stops', 'ly-form-start', 'ly-form-trails', 'ly-form-fleet', 'ly-form-frame', 'ly-form-contours', 'ly-form-contours-index', 'ly-form-contour-labels']
const SOURCES = ['form-around', 'form-window', 'form-cover', 'form-buildings', 'form-shade', 'form-rails', 'form-syntax', 'form-streets', 'form-ring', 'form-link', 'form-stops', 'form-start', 'form-fleet', 'form-frame']
/** Printed-map colours: one step per meaning, and the buildings recede on green. */
const INK: Partial<Record<Cover, [number, number, number]>> = { tree: [46, 107, 62], low: [150, 184, 112], water: [176, 200, 212] }

function coverPicture({ cover, size }: FormGreen): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const picture = ctx.createImageData(size, size)
  cover.forEach((c, i) => { const ink = INK[c]; if (ink) picture.data.set([...ink, 255], i * 4) })
  ctx.putImageData(picture, 0, 0)
  return canvas
}

/** Deep blue, thin enough that a low roof in a tower's shadow still shows. */
function shadePicture(canvas: HTMLCanvasElement, shade: CityShade, sun: Sun) {
  const dark = castShade(shade.grid, sun), across = Math.sqrt(dark.length), rim = shade.grid.rim ?? 0
  const size = canvas.width = canvas.height = across - 2 * rim
  const ctx = canvas.getContext('2d')!
  const picture = ctx.createImageData(size, size)
  const ink = new Uint32Array(picture.data.buffer)
  for (let i = 0; i < ink.length; i++) if (dark[(Math.floor(i / size) + rim) * across + (i % size) + rim]) ink[i] = 0xc84f3520 // ABGR: #20354f at 78%
  ctx.putImageData(picture, 0, 0)
}

/** Move the sun without drawing the city again. */
export function updateShade(map: MapLibreMap, shade: CityShade, sun: Sun) {
  const source = map.getSource('form-shade') as CanvasSource | undefined
  if (!source) return
  shadePicture(source.getCanvas(), shade, sun)
  source.play()
  source.pause()
}

/** What a lens draws. Null and undefined parts are left out. */
export interface FormParts { buildings?: FormBuildings | null; green?: FormGreen | null; walk?: CityWalk | null; stops?: CityStops | null; shade?: CityShade | null; syntax?: CitySyntax | null; credit?: string }
/** What changes while the lens is open. */
export interface FormNow { minutes: number; tracks: Iterable<Track>; sun: Sun; flow: Flow }

/** Full size on two maps, smaller where eight share the screen and the dots would
 *  hide the streets under them. */
const DOT = ['case', ['has', 'bikes'], ['min', 8, ['+', 2, ['*', 0.9, ['sqrt', ['coalesce', ['get', 'bikes'], 0]]]]], 5]
const dotSize = ['interpolate', ['linear'], ['zoom'], 12.5, ['*', 0.5, DOT], 14, DOT] as unknown as DataDrivenPropertyValueSpecification<number>

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const point = (coordinates: GeoJSON.Position, properties = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } })

/** Dark where you arrive first, bright where you arrive last, but never so bright
 *  that the edge of the walk fades into the paper; the other way round over the
 *  photo. The ruler that sets the minutes is painted from the same three colours,
 *  so it is also the key. */
type Ramp = Array<[number, string]>
const WALK_INK: Ramp = [[0, '#4d2600'], [5, '#945200'], [12, '#cc7700']]
const WALK_LIGHT: Ramp = [[0, '#fff4d8'], [5, '#fbb859'], [12, '#d97a06']]
export function walkInk(minute: number, paper = true): string {
  const ramp = paper ? WALK_INK : WALK_LIGHT
  const to = Math.max(1, ramp.findIndex(([m]) => m >= minute))
  const [[m0, a], [m1, b]] = [ramp[to - 1], ramp[to]]
  return `color-mix(in srgb, ${b} ${Math.round(((minute - m0) / (m1 - m0)) * 100)}%, ${a})`
}
const ramped = (value: unknown, ramp: Array<[number, string | number]>) => ['interpolate', ['linear'], value, ...ramp.flat()]
/** Grey where you do not arrive in time. */
const streetInk = (minutes: number, paper: boolean) => ['case', ['<=', ['coalesce', ['get', 't'], 99], minutes],
  ramped(['get', 't'], paper ? WALK_INK : WALK_LIGHT), paper ? '#d6d4cc' : '#4b5563'] as unknown as DataDrivenPropertyValueSpecification<string>

/** Quiet, ordinary, busy, busiest: the same figures in every city, so one colour
 *  means one thing on every map. */
export const FLOW_STEPS: Record<Flow, [number, number, number, number]> = { through: [0.5, 0.95, 1.2, 1.4], to: [0.5, 0.8, 1.1, 1.6] }
export const FLOW_INK = { paper: ['#c4ccd2', '#5b8ab0', '#b35f00', '#7a1f0c'], photo: ['#3d5468', '#5b8ab0', '#f99d1b', '#fff4d8'] }
function flowPaint(flow: Flow, paper: boolean) {
  const at = FLOW_STEPS[flow], ink = FLOW_INK[paper ? 'paper' : 'photo'], v = ['get', flow]
  const wide = (k: number) => ramped(v, at.map((x, i) => [x, [0.5, 1, 2.4, 4.2][i] * k]))
  return {
    'line-color': ramped(v, at.map((x, i) => [x, ink[i]])) as unknown as DataDrivenPropertyValueSpecification<string>,
    'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, wide(0.6), 15, wide(1.2), 18, wide(4)] as unknown as DataDrivenPropertyValueSpecification<number>,
  }
}
export function updateFlow(map: MapLibreMap, flow: Flow, paper: boolean) {
  if (!map.getLayer('ly-form-syntax')) return
  for (const [k, v] of Object.entries(flowPaint(flow, paper))) map.setPaintProperty('ly-form-syntax', k as 'line-color', v as string)
  map.setLayoutProperty('ly-form-syntax', 'line-sort-key', ['get', flow])
}

/** The walk in a straight line: what these minutes would reach with nothing in the way. */
function ring([lng, lat]: [number, number], minutes: number): GeoJSON.Feature {
  const dy = (minutes * WALK_M_PER_MIN) / 111_320, dx = dy / Math.cos((lat * Math.PI) / 180)
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: Array.from({ length: 97 }, (_, i) => [lng + dx * Math.cos((i * Math.PI) / 48), lat + dy * Math.sin((i * Math.PI) / 48)]) } }
}

function fleet(tracks: Iterable<Track>): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [...tracks].flatMap((track): GeoJSON.Feature[] => {
    const at = track.map((m) => [m.lng, m.lat]), last = track[track.length - 1]
    if (last.bikes === 0) return []
    return [point(at[at.length - 1], { bikes: last.bikes }), ...(at.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: at.slice(-5) } }] : [])]
  }) }
}

/** Bring minutes and vehicles up to date without drawing the city again. */
/** Streets an imagined link brings within the minutes shown, and only those. */
const gained = (minutes: number) => ['all', ['has', 'was'], ['<=', ['get', 't'], minutes], ['>', ['get', 'was'], minutes]] as unknown as FilterSpecification
const WHAT_IF = { paper: '#1b6ca8', photo: '#7cc4ee' }

export function updateMove(map: MapLibreMap, walk: CityWalk | null | undefined, now: FormNow, paper: boolean) {
  if (map.getLayer('ly-form-streets')) map.setPaintProperty('ly-form-streets', 'line-color', streetInk(now.minutes, paper))
  if (map.getLayer('ly-form-gain')) map.setFilter('ly-form-gain', gained(now.minutes))
  if (walk) (map.getSource('form-ring') as GeoJSONSource | undefined)?.setData(ring(walk.start, now.minutes))
  ;(map.getSource('form-fleet') as GeoJSONSource | undefined)?.setData(fleet(now.tracks))
}

const photo = (map: MapLibreMap, visibility: 'none' | 'visible') => {
  for (const l of map.getStyle().layers) if (l.type === 'raster' && !l.id.startsWith('ly-')) map.setLayoutProperty(l.id, 'visibility', visibility)
}

function clear(map: MapLibreMap) {
  for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id)
  for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id)
  for (const id of PLACE_NAMES) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
  photo(map, 'visible')
}

/** Keep the lens drawn while the caller wants it. It does not wait for the map to
 *  go quiet: with eight maps loading photos in 3D that takes long enough for the
 *  photo to stand under a heading that says figure-ground. */
export function keepForm(map: MapLibreMap, ground: Ground | null, over: Structure | null, center: [number, number], { buildings, green, walk, stops, shade, syntax, credit }: FormParts, now: { current: FormNow }, around: Around = 'streets', side = FORM_WINDOW_M): () => void {
  const paper = ground !== null, line = paper ? '#04060b' : '#f7f5ef', gap = paper ? '#f5f5f0' : '#04060b'
  const draw = () => {
    if (!map.getStyle()) return // `style.load` calls again
    clear(map)
    // Under paper the photo is not seen, so it is not asked for either.
    if (paper && around !== 'photo') photo(map, 'none')
    // The names are lettered for a photo; on paper they would be smudges.
    if (paper) for (const id of PLACE_NAMES) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none')
    // With the photograph around it, only the square itself is paper.
    if (!paper || around !== 'photo') map.addLayer({ id: 'ly-form-sheet', type: 'background', paint: paper ? { 'background-color': '#f5f5f0' } : { 'background-color': '#04060b', 'background-opacity': 0.62 } })
    const hasSquare = (ground === 'green' && !!green) || (ground === 'shade' && !!shade) || (ground === 'figure' && !!buildings) || (over === 'move' && !!walk) || (over === 'syntax' && !!syntax)
    if (paper && around !== 'blank') {
      if (around === 'streets') drawStreets(map)
      if (hasSquare) {
        const b = squareAround(center, side)
        map.addSource('form-window', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[b.west, b.south], [b.east, b.south], [b.east, b.north], [b.west, b.north], [b.west, b.south]]] } } })
        map.addLayer({ id: 'ly-form-window', type: 'fill', source: 'form-window', paint: { 'fill-color': '#f5f5f0', 'fill-antialias': false } })
      }
      // Under a structure the river is the reason for the detour, so it is shown.
      if (over && ground === 'figure' && around === 'streets') map.addLayer({ id: 'ly-form-water', type: 'fill', source: 'form-around', 'source-layer': 'water', paint: { 'fill-color': '#c9d8dd' } })
    }
    if (ground === 'green' && green) {
      const b = squareAround(center, green.size * 10)
      // The canvas itself: MapLibre fetches a picture by address, and the site's
      // security policy (public/_headers) refuses data: addresses.
      map.addSource('form-cover', { type: 'canvas', canvas: coverPicture(green), animate: false, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] })
      map.addLayer({ id: 'ly-form-cover', type: 'raster', source: 'form-cover', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } })
    }
    if (ground === 'shade' && shade) {
      map.addSource('form-buildings', { type: 'geojson', data: shade.solids, tolerance: 0, attribution: shade.credit })
      map.addLayer({ id: 'ly-form-buildings', type: 'fill', source: 'form-buildings', paint: { 'fill-color': ['case', ['==', ['get', 'src'], 'assumed'], '#dedbd0', ['has', 'h'], '#fffdf6', '#dedbd0'], 'fill-antialias': false } })
      const b = squareAround(center, side), canvas = document.createElement('canvas')
      shadePicture(canvas, shade, now.current.sun)
      map.addSource('form-shade', { type: 'canvas', canvas, animate: false, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] })
      map.addLayer({ id: 'ly-form-shade', type: 'raster', source: 'form-shade', paint: { 'raster-fade-duration': 0 } })
      map.addLayer({ id: 'ly-form-roofs', type: 'line', source: 'form-buildings', paint: { 'line-color': '#04060b', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.25, 16, 0.9], 'line-opacity': ['case', ['has', 'h'], 0.7, 0.3] } })
    }
    if (buildings && paper && ground !== 'shade') {
      map.addSource('form-buildings', { type: 'geojson', data: buildings.footprints, tolerance: 0, attribution: '© OpenStreetMap contributors · Overture Maps' })
      map.addLayer({ id: 'ly-form-buildings', type: 'fill', source: 'form-buildings', paint: ground === 'figure' ? (over ? { 'fill-color': '#e4e2d9', 'fill-antialias': false } : { 'fill-color': HEIGHT_FILL as never, 'fill-antialias': false }) : { 'fill-color': '#6e6c66', 'fill-opacity': 0.55, 'fill-antialias': false } /* soft edges would draw a line where two tiles meet */ })
    }
    if (over === 'syntax' && syntax) {
      map.addSource('form-syntax', { type: 'geojson', data: syntax.streets, attribution: `© OpenStreetMap contributors · Overture Maps ${syntax.release}` })
      map.addLayer({ id: 'ly-form-syntax', type: 'line', source: 'form-syntax', layout: { 'line-cap': 'round', 'line-join': 'round' } })
      updateFlow(map, now.current.flow, paper)
    }
    if (over === 'move') {
      const osm = '© OpenStreetMap contributors'
      if (walk) {
        map.addSource('form-rails', { type: 'geojson', data: walk.rails })
        map.addLayer({ id: 'ly-form-rails', type: 'line', source: 'form-rails', paint: { 'line-color': line, 'line-width': 1, 'line-opacity': 0.55, 'line-dasharray': [5, 3] } })
        map.addSource('form-streets', { type: 'geojson', data: walk.streets, attribution: `${osm} · Overture Maps ${walk.release}` })
        map.addLayer({ id: 'ly-form-streets', type: 'line', source: 'form-streets', layout: { 'line-cap': 'round' }, paint: { 'line-color': streetInk(now.current.minutes, paper), 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 0.7, 15, 2.4, 18, 14] } })
        if (walk.what) {
          const ink = WHAT_IF[paper ? 'paper' : 'photo']
          map.addLayer({ id: 'ly-form-gain', type: 'line', source: 'form-streets', filter: gained(now.current.minutes), layout: { 'line-cap': 'round' }, paint: { 'line-color': ink, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 1, 15, 3.2, 18, 16] } })
          map.addSource('form-link', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: walk.what.links } } })
          map.addLayer({ id: 'ly-form-link', type: 'line', source: 'form-link', paint: { 'line-color': ink, 'line-width': 6 } })
        }
        map.addSource('form-ring', { type: 'geojson', data: ring(walk.start, now.current.minutes) })
        map.addLayer({ id: 'ly-form-ring', type: 'line', source: 'form-ring', paint: { 'line-color': line, 'line-width': 1.5, 'line-dasharray': [3, 3] } })
      }
      if (stops) {
        map.addSource('form-stops', { type: 'geojson', data: stops.points, attribution: `${osm} · OpenFreeMap` })
        map.addLayer({ id: 'ly-form-stops', type: 'circle', source: 'form-stops', paint: { 'circle-radius': ['case', ['get', 'big'], 3.5, 1.75], 'circle-color': gap, 'circle-stroke-color': line, 'circle-stroke-width': ['case', ['get', 'big'], 1.5, 0.75] } })
      }
      if (walk) {
        map.addSource('form-start', { type: 'geojson', data: point(walk.start) })
        map.addLayer({ id: 'ly-form-start', type: 'circle', source: 'form-start', paint: { 'circle-radius': 5, 'circle-color': WALK_INK[0][1], 'circle-stroke-color': gap, 'circle-stroke-width': 2 } })
      }
      map.addSource('form-fleet', { type: 'geojson', data: empty, ...(credit ? { attribution: credit } : {}) })
      map.addLayer({ id: 'ly-form-trails', type: 'line', source: 'form-fleet', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': line, 'line-width': 3, 'line-opacity': 0.45 } })
      map.addLayer({ id: 'ly-form-fleet', type: 'circle', source: 'form-fleet', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': dotSize, 'circle-color': line, 'circle-stroke-color': gap, 'circle-stroke-width': 1.5 } })
      updateMove(map, walk, now.current, paper)
    }
    if (!ground && over === 'image') { arrange(map); return } // nothing measured in the square
    const { west, south, east, north } = squareAround(center, side)
    map.addSource('form-frame', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[west, south], [east, south], [east, north], [west, north], [west, south]] } }, ...(ground === 'green' ? { attribution: '© ESA WorldCover 2021, Copernicus Sentinel data' } : {}) })
    map.addLayer({ id: 'ly-form-frame', type: 'line', source: 'form-frame', paint: { 'line-color': line, 'line-width': 1, 'line-opacity': 0.5 } })
    arrange(map)
  }
  map.on('style.load', draw)
  try { draw() } catch { /* style mid-swap: `style.load` calls again */ }
  return () => {
    map.off('style.load', draw)
    try { clear(map) } catch { /* the map is gone, or its style is being replaced */ }
  }
}
