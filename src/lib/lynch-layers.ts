/**
 * Kevin Lynch's image of the city, all five elements on one map, in the order he
 * drew them: districts lie lowest, edges cut them, paths run over both, nodes sit
 * where paths meet, and a landmark stands on top of everything.
 *
 * The features are open-map stand-ins (data/city-image.ts), not what anyone in
 * the city was asked to draw. A district is a named place without a boundary, so
 * it is a ring of one size on screen and claims no extent.
 */
import type { FilterSpecification, GeoJSONSource, Map as MapLibreMap, SymbolLayerSpecification } from 'maplibre-gl'
import { arrange } from './layer-order'

export const LYNCH_INK = { districts: '#5b8ab0', edges: '#12354e', paths: '#c86f00', nodes: '#f5f5f0', landmarks: '#b3341f' }

function triangle(): ImageData {
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const x = c.getContext('2d')!
  x.beginPath(); x.moveTo(16, 4); x.lineTo(29, 28); x.lineTo(3, 28); x.closePath()
  x.fillStyle = LYNCH_INK.landmarks; x.fill()
  x.strokeStyle = '#f7f5ef'; x.lineWidth = 3; x.lineJoin = 'round'; x.stroke()
  return x.getImageData(0, 0, 32, 32)
}

const kind = (k: string): FilterSpecification => ['==', ['get', 'kind'], k]
const both = (...f: FilterSpecification[]): FilterSpecification => ['all', ...f] as FilterSpecification
const lines: FilterSpecification = ['==', ['geometry-type'], 'LineString']
const points: FilterSpecification = ['==', ['geometry-type'], 'Point']
/** Latin letters only: the font server's Thai is a looped face. */
const latin = (name: unknown) => typeof name === 'string' && /^[\u0020-\u024f\u1e00-\u1eff\u2010-\u2027]+$/.test(name)

/** Draw all five. Needs a loaded style; safe to call again. */
export function drawWholeImage(map: MapLibreMap, collection: GeoJSON.FeatureCollection, paper = false) {
  const data = { ...collection, features: collection.features.map((f) => (latin(f.properties?.name) ? f : { ...f, properties: { ...f.properties, name: '' } })) }
  const source = map.getSource('lynch') as GeoJSONSource | undefined
  if (source) { source.setData(data); return }
  if (!map.hasImage('lynch-landmark')) map.addImage('lynch-landmark', triangle(), { pixelRatio: 2 })
  map.addSource('lynch', { type: 'geojson', data, attribution: '© OpenStreetMap contributors' })
  const width = (w: number) => ['interpolate', ['linear'], ['zoom'], 12, w * 0.6, 16, w * 1.6] as unknown as number
  map.addLayer({ id: 'lynch-districts', type: 'circle', source: 'lynch', filter: both(kind('districts'), points), paint: { 'circle-radius': 17, 'circle-color': LYNCH_INK.districts, 'circle-opacity': 0.28, 'circle-stroke-color': '#b9d2e6', 'circle-stroke-width': 1.5, 'circle-pitch-alignment': 'map' } })
  for (const [id, w, colour, dash] of [['edges', 4.5, LYNCH_INK.edges, [0.5, 0.5]], ['paths', 2.4, LYNCH_INK.paths, undefined]] as const) {
    map.addLayer({ id: `lynch-${id}-casing`, type: 'line', source: 'lynch', filter: both(kind(id), lines), layout: { 'line-join': 'round' }, paint: { 'line-color': id === 'edges' ? '#b0c8d4' : '#f7f5ef', 'line-width': width(w + 1.6), 'line-opacity': 0.9 } })
    map.addLayer({ id: `lynch-${id}`, type: 'line', source: 'lynch', filter: both(kind(id), lines), layout: { 'line-join': 'round' }, paint: { 'line-color': colour, 'line-width': width(w), ...(dash ? { 'line-dasharray': [...dash] } : {}) } })
  }
  map.addLayer({ id: 'lynch-nodes', type: 'circle', source: 'lynch', filter: both(kind('nodes'), points), paint: { 'circle-radius': 6, 'circle-color': LYNCH_INK.nodes, 'circle-stroke-color': '#04060b', 'circle-stroke-width': 3 } })
  map.addLayer({ id: 'lynch-landmarks', type: 'symbol', source: 'lynch', filter: both(kind('landmarks'), points), layout: { 'icon-image': 'lynch-landmark', 'icon-padding': 0, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] } })
  // A style without a font server has no letters to set names in.
  if (map.getStyle().glyphs) {
    const ink = paper ? { 'text-color': '#04060b', 'text-halo-color': 'rgba(245, 245, 240, 0.92)', 'text-halo-width': 1.6 } : { 'text-color': '#fff4d8', 'text-halo-color': 'rgba(4, 6, 11, 0.9)', 'text-halo-width': 1.4 }
    // Wide margins, most important first: a few names that can be read.
    const size = { 'text-field': ['get', 'name'], 'text-max-width': 9, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] } as unknown as SymbolLayerSpecification['layout']
    map.addLayer({ id: 'lynch-names', type: 'symbol', source: 'lynch', minzoom: 12, filter: both(['match', ['get', 'kind'], ['nodes', 'landmarks'], true, false] as FilterSpecification, points), layout: { ...size, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-padding': 22, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.9 }, paint: ink })
    map.addLayer({ id: 'lynch-areas', type: 'symbol', source: 'lynch', filter: both(kind('districts'), points), layout: { ...size, 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-padding': 8 }, paint: ink })
  }
  arrange(map)
}

/** Take away everything the image of the city drew, whole or by element. */
export function clearImage(map: MapLibreMap) {
  for (const id of map.getLayersOrder()) if (/^(lynch|city-image)-/.test(id)) map.removeLayer(id)
  for (const id of ['lynch', 'city-image']) if (map.getSource(id)) map.removeSource(id)
}
