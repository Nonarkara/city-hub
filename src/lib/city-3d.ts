/**
 * City 3D: open terrain plus building footprints, for any MapLibre map.
 *
 * Conservation law: a building stands up only if something recorded its height.
 *   feature.h present  ⇔  feature.src names who said so
 * Everything else is drawn as a flat outline. It is a real building of unknown
 * height, and a guessed height looks exactly like a measured one on screen.
 * scripts/bake-city-buildings.py writes this contract; tests/city-3d.spec.ts
 * holds the shipped files to it.
 */
import { type ExpressionSpecification, Popup, type GeoJSONSource, type Map as MapLibreMap, type MapLayerMouseEvent } from 'maplibre-gl'
import type { CityConfig } from '../config/cities'
import { METRES_PER_FLOOR } from '../data/city-form'
import { daylight, sunAt } from './sun'
import { GRADE, type Weather } from './weather-fx'
import { PLACE_NAMES } from './place-names'
import { arrange } from './layer-order'
import coverage from '../config/building-coverage.json'

const TERRAIN = 'terrain-dem'
const BUILDINGS = 'city-buildings'
const SOLID = 'ly-city-3d'
const FLAT = 'ly-city-3d-flat'
const OUTLINE = 'ly-city-3d-outline'
const SCENE = [SOLID, OUTLINE, FLAT]
/** The lowest layer of the scene: a sheet drawn under this leaves 3D standing. */
export const SCENE_FLOOR = FLAT

export type HeightSource = 'height' | 'floors' | 'satellite' | 'estimated' | 'assumed'

export interface BuildingCoverage {
  total: number
  height: number
  floors: number
  satellite: number
  /** Machine estimates that came with the outline (Overture Maps). */
  estimated?: number
  unknown: number
  osmDate: string
}

export const BUILDINGS_FROM_ZOOM = 13
/** A 2 km square is few enough buildings to draw from further out. The same
 *  scale is a lower zoom in Canberra than in Bangkok, so 13 left it flat. */
const OUTLINES_FROM_ZOOM = 11

export function buildingCoverage(cityId: string): BuildingCoverage | null {
  return (coverage as Record<string, BuildingCoverage>)[cityId] ?? null
}

/** Outlines fetched for one square of a city. Given, they win over the city's
 *  own file, so that every map in a comparison is built from the same source. */
export interface Outlines { solids: GeoJSON.FeatureCollection; coverage: BuildingCoverage; credit?: string }

/** One flat colour for every building, and the moment whose sun lights them. */
export interface Look { colour?: string | ExpressionSpecification; when?: Date; weather?: Weather }

/** What the reader is looking at: how many heights somebody recorded, how many
 *  are estimates, how many are unknown, and how old the record is. */
export function coverageLine(city: Pick<CityConfig, 'id' | 'name' | 'side'>, outlines?: Outlines | null): string {
  const c = outlines?.coverage ?? buildingCoverage(city.id)
  if (!c) return `Terrain only. No buildings for ${city.name}.`
  const guessed = c.satellite + (c.estimated ?? 0)
  const n = (v: number) => v.toLocaleString('en')
  const date = new Date(c.osmDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return `Building heights: ${n(c.height + c.floors)} recorded, ${guessed ? `${n(guessed)} estimated from satellite, ` : ''}${n(c.unknown)} unknown and drawn flat. ${outlines ? `This ${city.side ? `${city.side} × ${city.side} m` : '2 × 2 km'}. Overture Maps` : 'OpenStreetMap'}, ${date}.`
}

export function describeHeight(props: { h?: number; src?: HeightSource; by?: string }): { value: string; source: string } {
  const by = props.by ?? 'OpenStreetMap'
  if (props.h == null || !props.src) return { value: 'Height unknown', source: `Outline from ${by}, which has no height for it.` }
  const value = `${Math.round(props.h)} m`
  switch (props.src) {
    case 'assumed': return { value: 'Height unknown', source: `Outline from ${by}. Drawn as a low house, ${props.h} m, so it casts a shadow. An assumption, not a record.` }
    case 'height': return { value, source: `Height recorded in ${by}.` }
    case 'floors': return { value: `about ${value}`, source: `${+(props.h / METRES_PER_FLOOR).toFixed(1)} floors in ${by}, at ${METRES_PER_FLOOR} m each.` }
    case 'estimated': return { value: `about ${value}`, source: `Estimated from satellite images. ${by}.` }
    // Checked in December 2026 against 2,512 Bangkok buildings with a recorded
    // height or floor count: out by about 3 m below 13 m tall and 13 to 15 m
    // between 50 and 100 m. It cannot see past 99 m, so towers read low.
    case 'satellite': return props.h >= 80
      ? { value: '80 m or more', source: 'Estimated from 2023 satellite images, which cannot measure past about 100 m. Google Open Buildings 2.5D.' }
      : { value: `about ${value}`, source: `Estimated from 2023 satellite images. Often out by ${props.h < 25 ? '3 to 6 m' : '15 m'}. Google Open Buildings 2.5D.` }
  }
}

const BY_HEIGHT: ExpressionSpecification = ['interpolate', ['linear'], ['get', 'h'], 4, '#5a6577', 12, '#7d8797', 25, '#a08a5c', 60, '#c8902f', 150, '#f99d1b']

/** Add, update or remove the 3D scene. Idempotent, and safe to call mid-swap:
 *  returns false when the style is not ready, so the caller can retry. */
export function applyCity3D(map: MapLibreMap, city: CityConfig | null, buildings = true, outlines?: Outlines | null, { colour, when = new Date(), weather }: Look = {}): boolean {
  const grade = weather && GRADE[weather]
  try {
    if (map.getLayer('basemap')) {
      const photo = { 'raster-saturation': grade?.saturation ?? 0, 'raster-brightness-min': grade?.min ?? 0, 'raster-brightness-max': grade?.max ?? 1, 'raster-contrast': grade?.contrast ?? 0 }
      for (const [k, v] of Object.entries(photo)) {
        // At once: over terrain the map keeps the picture it drew when the fade began.
        map.setPaintProperty('basemap', `${k}-transition` as 'raster-saturation', { duration: 0 } as never)
        map.setPaintProperty('basemap', k as 'raster-saturation', v)
      }
    }
    if (!city) {
      map.setTerrain(null)
      for (const id of SCENE) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of [BUILDINGS, TERRAIN]) if (map.getSource(id)) map.removeSource(id)
      return true
    }
    if (!map.getSource(TERRAIN)) {
      map.addSource(TERRAIN, {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 14,
        attribution: 'Terrain: Mapzen / AWS Terrain Tiles',
      })
    }
    // True relief. It was stretched 1.35×, which made hills 35% taller than the
    // buildings standing on them and the two cities' ground incomparable.
    map.setTerrain({ source: TERRAIN, exaggeration: 1 })
    // The sun where it stands over that city, so two cities are lit as they are.
    const { light, sky } = daylight(sunAt(when, city.center))
    map.setLight(grade ? { ...light, color: '#dfe6ec', intensity: grade.light } : light)
    map.setSky(grade?.sky ?? sky)

    // Another city's buildings go entirely, credits included: setData would
    // keep the first city's attribution line.
    const existing = map.getSource(BUILDINGS) as GeoJSONSource | undefined
    const data = outlines?.solids ?? city.buildings3dUrl
    if (existing && existing.serialize().data !== data) {
      for (const id of SCENE) if (map.getLayer(id)) map.removeLayer(id)
      map.removeSource(BUILDINGS)
    }
    if (!data) return true
    // Names and pins stay in front of the towers, not behind them.
    const names = map.getLayer(PLACE_NAMES[0]) ? PLACE_NAMES[0] : undefined
    const minzoom = outlines ? OUTLINES_FROM_ZOOM : BUILDINGS_FROM_ZOOM
    if (!map.getSource(BUILDINGS)) {
      map.addSource(BUILDINGS, {
        type: 'geojson',
        data,
        attribution: outlines?.credit ?? `© OpenStreetMap contributors${outlines ? ' · Overture Maps' : buildingCoverage(city.id)?.satellite ? ' · Google Open Buildings 2.5D' : ''}`,
      })
    }
    if (!map.getLayer(FLAT)) {
      map.addLayer({
        id: FLAT, type: 'fill', source: BUILDINGS, minzoom,
        filter: ['!', ['has', 'h']],
        paint: { 'fill-color': '#dbe4ee', 'fill-opacity': 0.16 },
      }, names)
    }
    // A line of its own: over satellite photos the tint alone vanished, and the
    // note under the map was pointing at nothing.
    if (!map.getLayer(OUTLINE)) {
      map.addLayer({
        id: OUTLINE, type: 'line', source: BUILDINGS, minzoom,
        filter: ['!', ['has', 'h']],
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 16, 1.4] },
      }, names)
    }
    if (!map.getLayer(SOLID)) {
      map.addLayer({
        id: SOLID, type: 'fill-extrusion', source: BUILDINGS, minzoom,
        filter: ['has', 'h'],
        paint: {
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': ['coalesce', ['get', 'base'], 0],
          'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-color': BY_HEIGHT,
          'fill-extrusion-opacity': 0.94,
        },
      }, names)
    }
    map.setPaintProperty(SOLID, 'fill-extrusion-color', colour ?? grade?.roofs ?? BY_HEIGHT)
    for (const id of SCENE) map.setLayoutProperty(id, 'visibility', buildings ? 'visible' : 'none')
    if (map.getLayer('ly-form-sheet') || map.getLayer('city-image-context')) arrange(map)
    return true
  } catch {
    return false // style mid-swap
  }
}

/** Keep the scene applied for as long as the caller wants it. `style.load`
 *  covers basemap swaps; `idle` covers a call made while the style was busy.
 *  (`once('load')` does not: it never fires again after the first load.) */
export function keepCity3D(map: MapLibreMap, city: CityConfig | null, buildings = true, outlines?: Outlines | null, look?: Look): () => void {
  const apply = () => { if (!applyCity3D(map, city, buildings, outlines, look)) map.once('idle', apply) }
  apply()
  map.on('style.load', apply)
  return () => { map.off('style.load', apply); map.off('idle', apply) }
}

/** Click a building, learn its height and who says so. */
export function wireBuildingPopup(map: MapLibreMap): () => void {
  let popup: Popup | null = null
  const onClick = (e: MapLayerMouseEvent) => {
    const props = e.features?.[0]?.properties as { h?: number; src?: HeightSource; by?: string; name?: string; id?: number } | undefined
    if (!props) return
    const { value, source } = describeHeight(props)
    // Built as nodes: names come from OpenStreetMap, which anyone can edit.
    const root = document.createElement('div')
    root.className = 'popup-building'
    const add = (tag: string, text: string) => { const el = document.createElement(tag); el.textContent = text; root.append(el); return el }
    if (props.name) add('span', props.name)
    add('strong', value)
    add('small', source)
    if (props.id) {
      const a = add('a', 'See it on OpenStreetMap ↗') as HTMLAnchorElement
      a.href = `https://www.openstreetmap.org/way/${Number(props.id)}`
      a.target = '_blank'
      a.rel = 'noreferrer'
    }
    // A new popup each time. Re-adding an open one lets its own close-on-click
    // handler, already queued for this same click, shut it again.
    popup?.remove()
    popup = new Popup({ closeButton: true, className: 'city-popup', maxWidth: '260px' }).setLngLat(e.lngLat).setDOMContent(root).addTo(map)
  }
  const point = () => { map.getCanvas().style.cursor = 'pointer' }
  const unpoint = () => { map.getCanvas().style.cursor = '' }
  // One handler over both layers, so features[0] is the building in front. Two
  // handlers let a flat outline behind a tower overwrite the tower's height.
  const layers = [SOLID, FLAT]
  map.on('click', layers, onClick); map.on('mouseenter', layers, point); map.on('mouseleave', layers, unpoint)
  return () => {
    popup?.remove()
    map.off('click', layers, onClick); map.off('mouseenter', layers, point); map.off('mouseleave', layers, unpoint)
  }
}
