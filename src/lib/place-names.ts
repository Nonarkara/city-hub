/**
 * Names on the photographs: places, rivers and main roads, from OpenFreeMap's
 * copy of OpenStreetMap. No key, no usage cap, credit required.
 *
 * Names are English or romanised. The font server's Thai is a looped face, and
 * this product does not set Thai in one.
 */
import type { ExpressionSpecification, FilterSpecification, Map as MapLibreMap, SymbolLayerSpecification, VectorSourceSpecification } from 'maplibre-gl'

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

const LEVELS = ['city', 'town', 'suburb', 'quarter', 'village', 'neighbourhood']
export interface Named { name: string; level: string; at: [number, number] }

/** One place is often mapped at two levels, a suburb and the quarter of the same
 *  name, and both were lettered. The lower one goes: `level|name` of each. Two
 *  places far apart may share a name, and both keep it. */
export function doubledNames(places: Named[]): string[] {
  const near = (a: Named, b: Named) => Math.hypot((a.at[0] - b.at[0]) * Math.cos((a.at[1] * Math.PI) / 180), a.at[1] - b.at[1]) < 0.03 // 3 km
  const out = new Set<string>()
  for (const a of places) if (places.some((b) => b.name === a.name && LEVELS.indexOf(b.level) < LEVELS.indexOf(a.level) && near(a, b))) out.add(`${a.level}|${a.name}`)
  return [...out].sort()
}

/** Keep every place lettered once as tiles arrive, until the returned function is called. */
export function keepNamesSingle(map: MapLibreMap): () => void {
  const base = PLACE_LAYERS[2].filter as ExpressionSpecification
  const check = () => {
    if (!map.getLayer('ly-place-names')) return
    const places = map.querySourceFeatures('places', { sourceLayer: 'place' }).flatMap(({ properties: p, geometry: g }): Named[] => {
      const name = p['name:en'] ?? p['name:latin']
      return name && g.type === 'Point' && LEVELS.includes(p.class) ? [{ name, level: p.class, at: g.coordinates as [number, number] }] : []
    })
    const filter = ['all', base, ['!', ['in', ['concat', ['get', 'class'], '|', NAME], ['literal', doubledNames(places)]]]] as FilterSpecification
    // Only when it changes: setting it draws the map again, which ends in another idle.
    if (JSON.stringify(map.getFilter('ly-place-names')) !== JSON.stringify(filter)) map.setFilter('ly-place-names', filter)
  }
  map.on('idle', check)
  return () => { map.off('idle', check) }
}
