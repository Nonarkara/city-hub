/**
 * Figure-ground, green and movement, drawn over whatever lens a pane shows.
 * The sheet hides the photo; what is left is exactly what data/city-form.ts and
 * data/city-walk.ts measured, and what data/live-fleet.ts heard.
 */
import type { CanvasSource, DataDrivenPropertyValueSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { FORM_WINDOW_M, squareAround, type Cover, type FormBuildings, type FormGreen } from '../data/city-form'
import { WALK_M_PER_MIN, type CityStops, type CityWalk } from '../data/city-walk'
import type { Track } from '../data/live-fleet'
import { castShade, type CityShade } from '../data/city-shade'
import { SCENE_FLOOR } from './city-3d'
import { PLACE_NAMES } from './place-names'
import type { Sun } from './sun'

export type FormLens = 'figure' | 'green' | 'shade' | 'move'
const LAYERS = ['ly-form-sheet', 'ly-form-cover', 'ly-form-buildings', 'ly-form-shade', 'ly-form-roofs', 'ly-form-rails', 'ly-form-streets', 'ly-form-ring', 'ly-form-stops', 'ly-form-start', 'ly-form-trails', 'ly-form-fleet', 'ly-form-frame']
const SOURCES = ['form-cover', 'form-buildings', 'form-shade', 'form-rails', 'form-streets', 'form-ring', 'form-stops', 'form-start', 'form-fleet', 'form-frame']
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
  const dark = castShade(shade.grid, sun)
  const size = canvas.width = canvas.height = Math.sqrt(dark.length)
  const ctx = canvas.getContext('2d')!
  const picture = ctx.createImageData(size, size)
  const ink = new Uint32Array(picture.data.buffer)
  for (let i = 0; i < dark.length; i++) if (dark[i]) ink[i] = 0xc84f3520 // ABGR: #20354f at 78%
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
export interface FormParts { buildings?: FormBuildings | null; green?: FormGreen | null; walk?: CityWalk | null; stops?: CityStops | null; shade?: CityShade | null; credit?: string }
/** What changes while the lens is open. */
export interface FormNow { minutes: number; tracks: Iterable<Track>; sun: Sun }

/** Full size on two maps, smaller where eight share the screen and the dots would
 *  hide the streets under them. */
const DOT = ['case', ['has', 'bikes'], ['min', 8, ['+', 2, ['*', 0.9, ['sqrt', ['coalesce', ['get', 'bikes'], 0]]]]], 5]
const dotSize = ['interpolate', ['linear'], ['zoom'], 12.5, ['*', 0.5, DOT], 14, DOT] as unknown as DataDrivenPropertyValueSpecification<number>

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const point = (coordinates: GeoJSON.Position, properties = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } })

/** Dark where you arrive first, bright where you arrive last, but never so bright
 *  that the edge of the walk fades into the paper. The ruler that sets
 *  the minutes is painted from the same three colours, so it is also the key. */
const WALK_INK: Array<[number, string]> = [[0, '#4d2600'], [5, '#945200'], [12, '#cc7700']]
export function walkInk(minute: number): string {
  const to = Math.max(1, WALK_INK.findIndex(([m]) => m >= minute))
  const [[m0, a], [m1, b]] = [WALK_INK[to - 1], WALK_INK[to]]
  return `color-mix(in srgb, ${b} ${Math.round(((minute - m0) / (m1 - m0)) * 100)}%, ${a})`
}
/** Grey where you do not arrive in time. */
const streetInk = (minutes: number): DataDrivenPropertyValueSpecification<string> => ['case', ['<=', ['coalesce', ['get', 't'], 99], minutes],
  ['interpolate', ['linear'], ['get', 't'], ...WALK_INK.flat()] as unknown as string, '#d6d4cc']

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
export function updateMove(map: MapLibreMap, walk: CityWalk | null | undefined, now: FormNow) {
  if (map.getLayer('ly-form-streets')) map.setPaintProperty('ly-form-streets', 'line-color', streetInk(now.minutes))
  if (walk) (map.getSource('form-ring') as GeoJSONSource | undefined)?.setData(ring(walk.start, now.minutes))
  ;(map.getSource('form-fleet') as GeoJSONSource | undefined)?.setData(fleet(now.tracks))
}

function clear(map: MapLibreMap) {
  for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id)
  for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id)
  for (const id of PLACE_NAMES) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
}

/** Keep the lens drawn while the caller wants it. It does not wait for the map to
 *  go quiet: with eight maps loading photos in 3D that takes long enough for the
 *  photo to stand under a heading that says figure-ground. */
export function keepForm(map: MapLibreMap, lens: FormLens, center: [number, number], { buildings, green, walk, stops, shade, credit }: FormParts, now: { current: FormNow }): () => void {
  const draw = () => {
    if (!map.getStyle()) return // `style.load` calls again
    clear(map)
    // In 3D the sheet goes under the buildings, which leaves the names above it.
    for (const id of PLACE_NAMES) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none')
    const under = map.getLayer(SCENE_FLOOR) ? SCENE_FLOOR : undefined
    map.addLayer({ id: 'ly-form-sheet', type: 'background', paint: { 'background-color': '#f5f5f0' } }, under)
    if (lens === 'green' && green) {
      const b = squareAround(center, green.size * 10)
      // The canvas itself: MapLibre fetches a picture by address, and the site's
      // security policy (public/_headers) refuses data: addresses.
      map.addSource('form-cover', { type: 'canvas', canvas: coverPicture(green), animate: false, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] })
      map.addLayer({ id: 'ly-form-cover', type: 'raster', source: 'form-cover', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, under)
    }
    if (lens === 'shade' && shade) {
      map.addSource('form-buildings', { type: 'geojson', data: shade.solids, tolerance: 0, attribution: shade.credit })
      map.addLayer({ id: 'ly-form-buildings', type: 'fill', source: 'form-buildings', paint: { 'fill-color': ['case', ['has', 'h'], '#fffdf6', '#dedbd0'], 'fill-antialias': false } }, under)
      const b = squareAround(center, FORM_WINDOW_M), canvas = document.createElement('canvas')
      shadePicture(canvas, shade, now.current.sun)
      map.addSource('form-shade', { type: 'canvas', canvas, animate: false, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] })
      map.addLayer({ id: 'ly-form-shade', type: 'raster', source: 'form-shade', paint: { 'raster-fade-duration': 0 } }, under)
      map.addLayer({ id: 'ly-form-roofs', type: 'line', source: 'form-buildings', paint: { 'line-color': '#04060b', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.25, 16, 0.9], 'line-opacity': ['case', ['has', 'h'], 0.7, 0.3] } }, under)
    }
    if (buildings && lens !== 'shade') {
      map.addSource('form-buildings', { type: 'geojson', data: buildings.footprints, tolerance: 0, attribution: '© OpenStreetMap contributors · Overture Maps' })
      map.addLayer({ id: 'ly-form-buildings', type: 'fill', source: 'form-buildings', paint: lens === 'figure' ? { 'fill-color': '#04060b' } : lens === 'move' ? { 'fill-color': '#e4e2d9', 'fill-antialias': false } : { 'fill-color': '#6e6c66', 'fill-opacity': 0.55, 'fill-antialias': false } /* soft edges would draw a line where two tiles meet */ }, under)
    }
    if (lens === 'move') {
      const osm = '© OpenStreetMap contributors'
      if (walk) {
        map.addSource('form-rails', { type: 'geojson', data: walk.rails })
        map.addLayer({ id: 'ly-form-rails', type: 'line', source: 'form-rails', paint: { 'line-color': '#04060b', 'line-width': 1, 'line-opacity': 0.55, 'line-dasharray': [5, 3] } }, under)
        map.addSource('form-streets', { type: 'geojson', data: walk.streets, attribution: `${osm} · Overture Maps ${walk.release}` })
        map.addLayer({ id: 'ly-form-streets', type: 'line', source: 'form-streets', layout: { 'line-cap': 'round' }, paint: { 'line-color': streetInk(now.current.minutes), 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 0.7, 15, 2.4, 18, 14] } }, under)
        map.addSource('form-ring', { type: 'geojson', data: ring(walk.start, now.current.minutes) })
        map.addLayer({ id: 'ly-form-ring', type: 'line', source: 'form-ring', paint: { 'line-color': '#04060b', 'line-width': 1.5, 'line-dasharray': [3, 3] } }, under)
      }
      if (stops) {
        map.addSource('form-stops', { type: 'geojson', data: stops.points, attribution: `${osm} · OpenFreeMap` })
        map.addLayer({ id: 'ly-form-stops', type: 'circle', source: 'form-stops', paint: { 'circle-radius': ['case', ['get', 'big'], 3.5, 1.75], 'circle-color': '#f5f5f0', 'circle-stroke-color': '#04060b', 'circle-stroke-width': ['case', ['get', 'big'], 1.5, 0.75] } }, under)
      }
      if (walk) {
        map.addSource('form-start', { type: 'geojson', data: point(walk.start) })
        map.addLayer({ id: 'ly-form-start', type: 'circle', source: 'form-start', paint: { 'circle-radius': 5, 'circle-color': WALK_INK[0][1], 'circle-stroke-color': '#f5f5f0', 'circle-stroke-width': 2 } }, under)
      }
      map.addSource('form-fleet', { type: 'geojson', data: empty, ...(credit ? { attribution: credit } : {}) })
      map.addLayer({ id: 'ly-form-trails', type: 'line', source: 'form-fleet', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#04060b', 'line-width': 3, 'line-opacity': 0.45 } }, under)
      map.addLayer({ id: 'ly-form-fleet', type: 'circle', source: 'form-fleet', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': dotSize, 'circle-color': '#04060b', 'circle-stroke-color': '#f5f5f0', 'circle-stroke-width': 1.5 } }, under)
      updateMove(map, walk, now.current)
    }
    const { west, south, east, north } = squareAround(center, FORM_WINDOW_M)
    map.addSource('form-frame', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[west, south], [east, south], [east, north], [west, north], [west, south]] } }, ...(lens === 'green' ? { attribution: '© ESA WorldCover 2021, Copernicus Sentinel data' } : {}) })
    map.addLayer({ id: 'ly-form-frame', type: 'line', source: 'form-frame', paint: { 'line-color': '#04060b', 'line-width': 1, 'line-opacity': 0.5 } }, under)
  }
  map.on('style.load', draw)
  try { draw() } catch { /* style mid-swap: `style.load` calls again */ }
  return () => {
    map.off('style.load', draw)
    try { clear(map) } catch { /* the map is gone, or its style is being replaced */ }
  }
}
