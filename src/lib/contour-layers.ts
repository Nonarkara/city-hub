/**
 * Contour overlay on a Compare map. Off until the reader asks. Labels sit
 * under street and place names. Embedded maps never turn this on unless the
 * caller opts in.
 */
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { arrange } from './layer-order'
import { contoursToGeoJSON, type ContourResult } from './terrain-contours'

const SRC = 'form-contours'
const LINE = 'ly-form-contours'
const INDEX = 'ly-form-contours-index'
const LABEL = 'ly-form-contour-labels'
export const CONTOUR_LAYERS = [LINE, INDEX, LABEL]

function labelsOf(result: ContourResult): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  const used: Array<[number, number]> = []
  for (const line of result.lines.filter((l) => l.index && l.coordinates.length > 2)) {
    const mid = line.coordinates[Math.floor(line.coordinates.length / 2)]
    if (used.some(([x, y]) => Math.hypot(x - mid[0], y - mid[1]) < 0.002)) continue
    used.push(mid)
    features.push({ type: 'Feature', properties: { elevation: `${Math.round(line.elevation)} m` }, geometry: { type: 'Point', coordinates: mid } })
    if (features.length >= 8) break
  }
  return { type: 'FeatureCollection', features }
}

export function applyContours(map: MapLibreMap, result: ContourResult | null, paper: boolean): boolean {
  try {
    if (!result) {
      for (const id of CONTOUR_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(SRC)) map.removeSource(SRC)
      if (map.getSource(`${SRC}-labels`)) map.removeSource(`${SRC}-labels`)
      return true
    }
    const data = contoursToGeoJSON(result)
    const labels = labelsOf(result)
    const ink = paper ? '#5b4a32' : '#d8c7a2'
    if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data, attribution: 'Terrain: Mapzen / AWS Terrain Tiles' })
    else (map.getSource(SRC) as GeoJSONSource).setData(data)
    if (!map.getSource(`${SRC}-labels`)) map.addSource(`${SRC}-labels`, { type: 'geojson', data: labels })
    else (map.getSource(`${SRC}-labels`) as GeoJSONSource).setData(labels)
    if (!map.getLayer(LINE)) {
      map.addLayer({
        id: LINE, type: 'line', source: SRC, filter: ['!', ['get', 'index']],
        paint: { 'line-color': ink, 'line-width': 0.8, 'line-opacity': 0.75 },
      })
    }
    if (!map.getLayer(INDEX)) {
      map.addLayer({
        id: INDEX, type: 'line', source: SRC, filter: ['==', ['get', 'index'], true],
        paint: { 'line-color': ink, 'line-width': 1.8, 'line-opacity': 0.9 },
      })
    }
    if (!map.getLayer(LABEL)) {
      map.addLayer({
        id: LABEL, type: 'symbol', source: `${SRC}-labels`,
        layout: { 'text-field': ['get', 'elevation'], 'text-size': 10, 'text-font': ['Noto Sans Regular'], 'text-allow-overlap': false },
        paint: { 'text-color': ink, 'text-halo-color': paper ? '#f5f5f0' : '#04060b', 'text-halo-width': 1.2 },
      })
    }
    arrange(map)
    return true
  } catch {
    return false
  }
}

export function keepContours(map: MapLibreMap, result: ContourResult | null, paper: boolean): () => void {
  const apply = () => { if (!applyContours(map, result, paper)) map.once('idle', apply) }
  apply()
  map.on('style.load', apply)
  return () => {
    map.off('style.load', apply)
    map.off('idle', apply)
    try { applyContours(map, null, paper) } catch { /* map gone */ }
  }
}
