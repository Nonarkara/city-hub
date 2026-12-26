/**
 * useGlobalOverlays — real-time planetary layers that ride on top of ANY
 * basemap lens, for ANY city. Independent of the Bangkok layer engine.
 *
 *   - night / heat / green / haze : NASA GIBS rasters, any city
 *   - quakes : USGS earthquakes, last 24h, magnitude-scaled, click for detail
 *   - radar  : RainViewer precipitation radar, latest frame
 *
 * Intel rasters are inserted under the live point layers so quakes and radar
 * stay readable on top. Survives lens switches by re-adding on 'style.load'
 * (setStyle wipes sources). Popup handlers are wired once; layer-scoped
 * map.on() is a no-op when the layer is absent, so re-adds never duplicate listeners.
 */
import { useEffect, useRef } from 'react'
import type { Map as MapLibre, GeoJSONSource, ExpressionSpecification } from 'maplibre-gl'
import { escapeHtml } from '../../lib/sanitize'
import { Popup } from 'maplibre-gl'
import { fetchEarthquakes24h } from '../../data/usgs'
import { fetchRadarTileTemplate } from '../../data/rainviewer'
import { gibsLstTiles, gibsNdviTiles, gibsNightLightsTiles } from '../../data/nasa-gibs'
import { gibsAerosolTileTemplate } from '../../data/nasa'

const OVERLAY_IDS = ['night', 'heat', 'green', 'haze', 'radar', 'quakes'] as const

const INTEL_RASTER: Record<string, { tiles: () => string; maxzoom: number; opacity: number; attribution: string }> = {
  night: { tiles: () => gibsNightLightsTiles(), maxzoom: 8, opacity: 0.9, attribution: 'NASA GIBS VIIRS Black Marble' },
  heat:  { tiles: () => gibsLstTiles(),          maxzoom: 7, opacity: 0.7, attribution: 'NASA GIBS MODIS land surface temperature' },
  green: { tiles: () => gibsNdviTiles(),         maxzoom: 9, opacity: 0.72, attribution: 'NASA GIBS MODIS NDVI' },
  haze:  { tiles: () => gibsAerosolTileTemplate(), maxzoom: 6, opacity: 0.8, attribution: 'NASA GIBS MODIS aerosol optical depth' },
}

const SOURCE: Record<string, string> = {
  night: 'src-ov-night', heat: 'src-ov-heat', green: 'src-ov-green', haze: 'src-ov-haze',
  quakes: 'src-quakes', radar: 'src-radar',
}
const LAYERS: Record<string, string[]> = {
  night: ['ly-ov-night'], heat: ['ly-ov-heat'], green: ['ly-ov-green'], haze: ['ly-ov-haze'],
  quakes: ['ly-quakes-halo', 'ly-quakes-core'],
  radar:  ['ly-radar'],
}

// Magnitude → colour ramp (green calm → maroon severe)
const MAG_COLOR: ExpressionSpecification = [
  'interpolate', ['linear'], ['get', 'mag'],
  1, '#8bc34a', 3, '#fdd835', 4.5, '#fb8c00', 6, '#e53935', 7, '#7e0023',
]

export function useGlobalOverlays(map: MapLibre | null, active: Set<string>) {
  const wiredRef = useRef(false)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (!map) return

    if (!wiredRef.current) {
      wiredRef.current = true
      wireQuakePopup(map)
    }

    const reconcile = async () => {
      for (const id of OVERLAY_IDS) {
        const wanted = active.has(id)
        const present = !!map.getSource(SOURCE[id])
        if (wanted && !present) {
          if (id === 'quakes') await addQuakes(map)
          else if (id === 'radar') await addRadar(map)
          else if (INTEL_RASTER[id]) addIntelRaster(map, id)
        }
        // Asked again after the await: a layer switched off while its feed was
        // loading used to arrive anyway.
        if (!activeRef.current.has(id) && map.getSource(SOURCE[id])) {
          for (const lid of LAYERS[id]) if (map.getLayer(lid)) map.removeLayer(lid)
          map.removeSource(SOURCE[id])
        }
      }
    }

    // `idle`, not `load`: load fires once per map, so a layer switched on while
    // tiles were still arriving waited for an event that never came again.
    if (map.isStyleLoaded()) reconcile()
    else map.once('idle', reconcile)

    const onStyleLoad = () => reconcile()
    map.on('style.load', onStyleLoad)

    // Keep the quake layer live — refresh the feed every 5 min via setData.
    const timer = window.setInterval(async () => {
      if (!active.has('quakes')) return
      const src = map.getSource('src-quakes') as GeoJSONSource | undefined
      if (!src) return
      const data = await fetchEarthquakes24h().catch(() => null)
      if (data) src.setData(data as GeoJSON.FeatureCollection)
    }, 5 * 60 * 1000)

    return () => { map.off('idle', reconcile); map.off('style.load', onStyleLoad); window.clearInterval(timer) }
  }, [map, active])
}

/** Satellite intel under quakes and radar, so the live marks stay on top. */
function addIntelRaster(map: MapLibre, id: string) {
  const spec = INTEL_RASTER[id]
  const sourceId = SOURCE[id]
  const layerId = LAYERS[id][0]
  if (!spec || map.getSource(sourceId)) return
  map.addSource(sourceId, {
    type: 'raster',
    tiles: [spec.tiles()],
    tileSize: 256,
    maxzoom: spec.maxzoom,
    attribution: spec.attribution,
  })
  const beforeId = ['ly-quakes-halo', 'ly-radar'].find((lid) => map.getLayer(lid))
  map.addLayer({
    id: layerId,
    type: 'raster',
    source: sourceId,
    paint: { 'raster-opacity': spec.opacity },
  }, beforeId)
}

async function addQuakes(map: MapLibre) {
  const data = await fetchEarthquakes24h().catch(() => null)
  if (!data || map.getSource('src-quakes')) return
  map.addSource('src-quakes', { type: 'geojson', data, generateId: true })

  // Soft halo sized by magnitude
  map.addLayer({
    id: 'ly-quakes-halo',
    type: 'circle',
    source: 'src-quakes',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 1, 4, 3, 10, 5, 22, 7, 42],
      'circle-color': MAG_COLOR,
      'circle-opacity': 0.18,
      'circle-stroke-width': 1,
      'circle-stroke-color': MAG_COLOR,
      'circle-stroke-opacity': 0.6,
    },
  })
  // Bright core
  map.addLayer({
    id: 'ly-quakes-core',
    type: 'circle',
    source: 'src-quakes',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 1, 1.5, 4, 4, 7, 8],
      'circle-color': MAG_COLOR,
      'circle-stroke-width': 0.5,
      'circle-stroke-color': '#ffffff',
      'circle-opacity': 0.95,
    },
  })
}

async function addRadar(map: MapLibre) {
  const tiles = await fetchRadarTileTemplate().catch(() => null)
  if (!tiles || map.getSource('src-radar')) return
  map.addSource('src-radar', {
    type: 'raster',
    tiles: [tiles],
    tileSize: 256,
    attribution: '© RainViewer',
  })
  // Insert below labels (if the raster style has them) so place names stay on top.
  const beforeId = map.getLayer('labels') ? 'labels' : undefined
  map.addLayer({
    id: 'ly-radar',
    type: 'raster',
    source: 'src-radar',
    paint: { 'raster-opacity': 0.6 },
  }, beforeId)
}

function wireQuakePopup(map: MapLibre) {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  map.on('click', 'ly-quakes-core', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const p = f.properties ?? {}
    const coords = (f.geometry.coordinates as number[]).slice(0, 2) as [number, number]
    const depth = (f.geometry.coordinates as number[])[2]
    const when = p.time ? new Date(Number(p.time)).toUTCString() : '—'
    const safe = (s: unknown) => escapeHtml(s ?? '—')
    const html = `
      <div class="popup-quake">
        <div class="popup-quake-mag">M ${Number(p.mag ?? 0).toFixed(1)}</div>
        <div class="popup-quake-place">${safe(p.place)}</div>
        <div class="popup-quake-meta">DEPTH ${typeof depth === 'number' ? depth.toFixed(0) : '—'} km · ${safe(when)}</div>
      </div>`
    popup.setLngLat(coords).setHTML(html).addTo(map)
  })
  map.on('mouseenter', 'ly-quakes-core', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-quakes-core', () => { map.getCanvas().style.cursor = '' })
}
