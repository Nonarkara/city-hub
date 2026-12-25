/**
 * Names on the photographs: places, rivers and main roads, from OpenFreeMap's
 * copy of OpenStreetMap. No key, no usage cap, credit required.
 *
 * Names are English or romanised. The font server's Thai is a looped face, and
 * this product does not set Thai in one.
 */
import type { ExpressionSpecification, SymbolLayerSpecification, VectorSourceSpecification } from 'maplibre-gl'

export const PLACE_SOURCE: VectorSourceSpecification = {
  type: 'vector', url: 'https://tiles.openfreemap.org/planet',
  attribution: '© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap',
}

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name:latin']]
const halo = { 'text-halo-color': 'rgba(4, 6, 11, 0.85)', 'text-halo-width': 1.4 }

/** Lowest first: anything drawn under PLACE_NAMES[0] is under every name. */
export const PLACE_LAYERS: SymbolLayerSpecification[] = [
  {
    id: 'ly-road-names', type: 'symbol', source: 'places', 'source-layer': 'transportation_name', minzoom: 14,
    filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], true, false],
    layout: { 'symbol-placement': 'line', 'text-pitch-alignment': 'viewport', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'symbol-spacing': 420 },
    paint: { 'text-color': '#e8e4d8', ...halo },
  },
  {
    id: 'ly-water-names', type: 'symbol', source: 'places', 'source-layer': 'waterway', minzoom: 11,
    filter: ['match', ['get', 'class'], ['river', 'canal'], true, false],
    layout: { 'symbol-placement': 'line', 'text-pitch-alignment': 'viewport', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-letter-spacing': 0.12, 'symbol-spacing': 500 },
    paint: { 'text-color': '#b0c8d4', ...halo },
  },
  {
    id: 'ly-place-names', type: 'symbol', source: 'places', 'source-layer': 'place',
    filter: ['match', ['get', 'class'], ['city', 'town', 'suburb', 'quarter', 'neighbourhood', 'village'], true, false],
    layout: {
      'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-max-width': 8, 'text-padding': 6,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      'text-size': ['match', ['get', 'class'], 'city', 16, 'town', 14, 'suburb', 13, 12],
    },
    paint: { 'text-color': '#f7f5ef', ...halo },
  },
]
export const PLACE_NAMES = PLACE_LAYERS.map((l) => l.id)
