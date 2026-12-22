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
import { Popup, type GeoJSONSource, type Map as MapLibreMap, type MapLayerMouseEvent } from 'maplibre-gl'
import type { CityConfig } from '../config/cities'
import coverage from '../config/building-coverage.json'

const TERRAIN = 'terrain-dem'
const BUILDINGS = 'city-buildings'
const SOLID = 'ly-city-3d'
const FLAT = 'ly-city-3d-flat'

export type HeightSource = 'height' | 'floors' | 'satellite'

export interface BuildingCoverage {
  total: number
  height: number
  floors: number
  satellite: number
  unknown: number
  osmDate: string
}

export const METRES_PER_FLOOR = 3

export function buildingCoverage(cityId: string): BuildingCoverage | null {
  return (coverage as Record<string, BuildingCoverage>)[cityId] ?? null
}

/** One line a reader can check: how many of these buildings have a height. */
export function coverageLine(city: Pick<CityConfig, 'id' | 'name'>): string {
  const c = buildingCoverage(city.id)
  if (!c) return `Terrain only. No building file for ${city.name} yet.`
  const known = c.total - c.unknown
  return `${known.toLocaleString('en')} of ${c.total.toLocaleString('en')} buildings have a sourced height. The rest lie flat.`
}

export function describeHeight(props: { h?: number; src?: HeightSource }): { value: string; source: string } {
  if (props.h == null || !props.src) return { value: 'Height unknown', source: 'Outline from OpenStreetMap. Nobody has recorded a height.' }
  const value = `${Math.round(props.h)} m`
  switch (props.src) {
    case 'height': return { value, source: 'Height recorded in OpenStreetMap.' }
    case 'floors': return { value: `about ${value}`, source: `${Math.round(props.h / METRES_PER_FLOOR)} floors in OpenStreetMap, at ${METRES_PER_FLOOR} m each.` }
    // Checked in December 2026 against 2,512 Bangkok buildings with a recorded
    // height or floor count: out by about 3 m below 13 m tall and 13 to 15 m
    // between 50 and 100 m. It cannot see past 99 m, so towers read low.
    case 'satellite': return props.h >= 80
      ? { value: '80 m or more', source: 'Estimated from 2023 satellite images, which cannot measure past about 100 m. Google Open Buildings 2.5D.' }
      : { value: `about ${value}`, source: `Estimated from 2023 satellite images. Often out by ${props.h < 25 ? '3 to 6 m' : '15 m'}. Google Open Buildings 2.5D.` }
  }
}

/** Add, update or remove the 3D scene. Idempotent, and safe to call mid-swap:
 *  returns false when the style is not ready, so the caller can retry. */
export function applyCity3D(map: MapLibreMap, city: CityConfig | null): boolean {
  try {
    if (!city) {
      map.setTerrain(null)
      for (const id of [SOLID, FLAT]) if (map.getLayer(id)) map.removeLayer(id)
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
    map.setSky({
      'sky-color': '#0a1830', 'horizon-color': '#16324f', 'fog-color': '#05070d',
      'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.6,
    })

    if (!city.buildings3dUrl) {
      for (const id of [SOLID, FLAT]) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(BUILDINGS)) map.removeSource(BUILDINGS)
      return true
    }
    const existing = map.getSource(BUILDINGS) as GeoJSONSource | undefined
    // Moving between two 3D cities must swap the buildings, not keep the first
    // city's. setData with the same URL would refetch, so compare first.
    if (existing && existing.serialize().data !== city.buildings3dUrl) existing.setData(city.buildings3dUrl)
    if (!existing) {
      map.addSource(BUILDINGS, {
        type: 'geojson',
        data: city.buildings3dUrl,
        attribution: `© OpenStreetMap contributors${buildingCoverage(city.id)?.satellite ? ' · Google Open Buildings 2.5D' : ''}`,
      })
    }
    if (!map.getLayer(FLAT)) {
      map.addLayer({
        id: FLAT, type: 'fill', source: BUILDINGS, minzoom: 13,
        filter: ['!', ['has', 'h']],
        paint: { 'fill-color': '#9fb0c4', 'fill-opacity': 0.28, 'fill-outline-color': '#dbe4ee' },
      })
    }
    if (!map.getLayer(SOLID)) {
      map.addLayer({
        id: SOLID, type: 'fill-extrusion', source: BUILDINGS, minzoom: 13,
        filter: ['has', 'h'],
        paint: {
          'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-base': ['coalesce', ['get', 'base'], 0],
          'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-color': [
            'interpolate', ['linear'], ['get', 'h'],
            4, '#5a6577', 12, '#7d8797', 25, '#a08a5c', 60, '#c8902f', 150, '#f99d1b',
          ],
          'fill-extrusion-opacity': 0.94,
        },
      })
    }
    return true
  } catch {
    return false // style mid-swap
  }
}

/** Keep the scene applied for as long as the caller wants it. `style.load`
 *  covers basemap swaps; `idle` covers a call made while the style was busy.
 *  (`once('load')` does not: it never fires again after the first load.) */
export function keepCity3D(map: MapLibreMap, city: CityConfig | null): () => void {
  const apply = () => { if (!applyCity3D(map, city)) map.once('idle', apply) }
  apply()
  map.on('style.load', apply)
  return () => { map.off('style.load', apply); map.off('idle', apply) }
}

/** Click a building, learn its height and who says so. */
export function wireBuildingPopup(map: MapLibreMap): () => void {
  const popup = new Popup({ closeButton: true, className: 'city-popup', maxWidth: '260px' })
  const onClick = (e: MapLayerMouseEvent) => {
    const props = e.features?.[0]?.properties as { h?: number; src?: HeightSource; name?: string; id?: number } | undefined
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
    popup.setLngLat(e.lngLat).setDOMContent(root).addTo(map)
  }
  const point = () => { map.getCanvas().style.cursor = 'pointer' }
  const unpoint = () => { map.getCanvas().style.cursor = '' }
  for (const id of [SOLID, FLAT]) {
    map.on('click', id, onClick); map.on('mouseenter', id, point); map.on('mouseleave', id, unpoint)
  }
  return () => {
    popup.remove()
    for (const id of [SOLID, FLAT]) {
      map.off('click', id, onClick); map.off('mouseenter', id, point); map.off('mouseleave', id, unpoint)
    }
  }
}
