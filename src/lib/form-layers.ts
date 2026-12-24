/**
 * Figure-ground and green, drawn over whatever lens a pane shows.
 * The sheet hides the photo; what is left is exactly what data/city-form.ts measured.
 */
import type { Map as MapLibreMap } from 'maplibre-gl'
import { FORM_WINDOW_M, squareAround, type Cover, type FormBuildings, type FormGreen } from '../data/city-form'
import { SCENE_FLOOR } from './city-3d'

export type FormLens = 'figure' | 'green'
const LAYERS = ['ly-form-sheet', 'ly-form-cover', 'ly-form-buildings', 'ly-form-frame']
const SOURCES = ['form-cover', 'form-buildings', 'form-frame']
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

function clear(map: MapLibreMap) {
  for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id)
  for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id)
}

/** Keep the lens drawn while the caller wants it. It does not wait for the map to
 *  go quiet: with eight maps loading photos in 3D that takes long enough for the
 *  photo to stand under a heading that says figure-ground. */
export function keepForm(map: MapLibreMap, lens: FormLens, center: [number, number], buildings: FormBuildings | null, green: FormGreen | null): () => void {
  const draw = () => {
    if (!map.getStyle()) return // `style.load` calls again
    clear(map)
    const under = map.getLayer(SCENE_FLOOR) ? SCENE_FLOOR : undefined
    map.addLayer({ id: 'ly-form-sheet', type: 'background', paint: { 'background-color': '#f5f5f0' } }, under)
    if (lens === 'green' && green) {
      const b = squareAround(center, green.size * 10)
      // The canvas itself: MapLibre fetches a picture by address, and the site's
      // security policy (public/_headers) refuses data: addresses.
      map.addSource('form-cover', { type: 'canvas', canvas: coverPicture(green), animate: false, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] })
      map.addLayer({ id: 'ly-form-cover', type: 'raster', source: 'form-cover', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, under)
    }
    if (buildings) {
      map.addSource('form-buildings', { type: 'geojson', data: buildings.footprints, tolerance: 0, attribution: '© OpenStreetMap contributors · Overture Maps' })
      map.addLayer({ id: 'ly-form-buildings', type: 'fill', source: 'form-buildings', paint: lens === 'figure' ? { 'fill-color': '#04060b' } : { 'fill-color': '#6e6c66', 'fill-opacity': 0.55, 'fill-antialias': false } /* soft edges would draw a line where two tiles meet */ }, under)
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
