/**
 * Single hook that owns all Bangkok layer management.
 *
 * Pattern (per geopolitics map-engine.ts):
 *   - Layers are added lazily on first activation
 *   - Toggle = set visibility 'visible' | 'none'
 *   - Data fetchers go through cachedFetch (TTL + dedup)
 *
 * Adds layers via standard Mapbox GL JS addSource/addLayer (API compatible
 * with the prior MapLibre integration — same call signatures).
 */
import { useEffect, useRef } from 'react'
import type { Map as MapLibre, Popup as MapLibrePopup } from 'maplibre-gl'
import { Popup } from 'maplibre-gl'
import { bangkokAQIStations, bangkokPm25Live, thailandFires24h, centralFloods, bangkokHistoricalFloods } from '../../data/gistda'
import { pm25ToRisk, civicToRisk, RISK_FILL, RISK_BORDER, RISK_COLOR, type RiskLevel } from '../../lib/risk'
import { type DistrictSummary } from '../../hooks/useDistrictData'
import { getDistrictPop } from '../../data/district-populations'
import { firmsThailand24h, gibsAerosolTileTemplate } from '../../data/nasa'
import { gibsTrueColorTiles, gibsNightLightsTiles, gibsLstTiles, gibsNdviTiles, esriWorldImageryTiles, sentinel2CloudlessTiles } from '../../data/nasa-gibs'
import { bangkokWAQIStations } from '../../data/waqi'
import { longdoBasemapTiles, longdoKeyAvailable } from '../../data/longdo'
import { SCENE_FLOOR } from '../../lib/city-3d'
import { PLACE_NAMES } from '../../lib/place-names'
import { longdoTrafficTiles, fetchLongdoEvents, eventsToGeoJSON } from '../../data/longdo-traffic'
import { fetchEETiles } from '../../data/alphaearth'
import { loadBangkokRail, loadBangkokKhet } from '../../data/bma'
import { fetchTraffyGeoJSON } from '../../data/traffy'
import { bangkokAQI } from '../../data/openmeteo-aq'
import { fetchAir4ThaiGeoJSON } from '../../data/air4thai'
import { fetchEarthquakeGeoJSON } from '../../data/tmd-earthquake'
import { fetchOsmEmergency, fetchOsmEducation, takeOsmDegradedNotice } from '../../data/osm-pois'
import { useToastStore } from '../../store/toastStore'
import { fetchWaterQualityGeoJSON } from '../../data/thaiwater'
import { asOf, canalGeoJSON, fetchCanals } from '../../data/bma-canals'
import { fetchTrafficIncidentGeoJSON, fetchBangkokTrafficFlow, tomtomKeyAvailable } from '../../data/tomtom-traffic'
import { fetchAirbnbGeoJSON } from '../../data/airbnb'
import { PM25_COLORS, AQI_COLORS } from '../../config/bangkok-layers'
import { fetchOpenAQLatest } from '../../data/openaq'
import { fetchOWMWeather } from '../../data/openweathermap'
import { fetchMockGTFSRealtime } from '../../data/gtfs-rt'
import { bangkokHistoricalEventsGeoJSON } from '../../data/historical-events'

interface LayerLoadState {
  loaded: Set<string>
  loading: Set<string>
  wiredPopups: Set<string>
  popups: MapLibrePopup[]
}

export function useBangkokLayers(
  map: MapLibre | null,
  activeIds: Set<string>,
  bangkokMode: boolean,
  activeDate: string,
  onDistrictClick?: (d: DistrictSummary) => void,
  selectedDistrictId?: string | null,
) {
  const stateRef = useRef<LayerLoadState>({
    loaded: new Set(),
    loading: new Set(),
    wiredPopups: new Set(),
    popups: [],
  })
  const lastDateRef = useRef(activeDate)
  // Keep callback ref current so the once-wired listener always calls the latest handler
  const onDistrictClickRef = useRef<((d: DistrictSummary) => void) | undefined>(onDistrictClick)
  onDistrictClickRef.current = onDistrictClick

  // Latest-values refs so in-flight layer loads can re-check current state
  // instead of acting on a stale closure after a city switch / layer toggle.
  const activeIdsRef = useRef(activeIds)
  activeIdsRef.current = activeIds
  const bangkokModeRef = useRef(bangkokMode)
  bangkokModeRef.current = bangkokMode

  // District highlight layer state
  const selectedDistrictRef = useRef<string | null>(null)
  selectedDistrictRef.current = selectedDistrictId ?? null

  // Cleanup when Bangkok mode deactivates
  useEffect(() => {
    if (bangkokMode || !map) return
    const state = stateRef.current
    state.loaded.forEach((id) => {
      // One bad entry (e.g. a source still in use by an unlisted layer) must
      // never abort the rest of the cleanup.
      try {
        LAYER_IDS_FOR_TOGGLE[id]?.forEach((layerId) => {
          if (map.getLayer(layerId)) map.removeLayer(layerId)
        })
        const srcId = SOURCE_ID_FOR_TOGGLE[id]
        if (srcId && map.getSource(srcId)) map.removeSource(srcId)
      } catch (err) {
        console.warn(`[bangkok-layers] teardown failed for ${id}:`, err)
      }
    })
    state.loaded.clear()
    state.popups.forEach((p) => {
      try { p.remove() } catch (err) { console.warn('[bangkok-layers] popup removal failed:', err) }
    })
    state.popups = []
    state.wiredPopups.clear()
  }, [bangkokMode, map])

  useEffect(() => {
    if (!map || !bangkokMode) return

    const reconcile = () => {
      const state = stateRef.current

      // If activeDate changed, drop temporal layers so they get reloaded
      const dateChanged = lastDateRef.current !== activeDate
      lastDateRef.current = activeDate
      if (dateChanged) {
        const temporalLayers = new Set([
          'dynamic-world', 'sentinel1-sar', 'landsat-thermal',
          'alphaearth-embeddings', 'sat-s5p-no2', 'sat-s5p-co', 'sat-s5p-so2', 'sat-ghsl-pop',
          'gibs-aod', 'sat-true-color', 'sat-night-lights', 'sat-surface-temp', 'sat-ndvi'
        ])
        for (const id of state.loaded) {
          if (temporalLayers.has(id)) {
            LAYER_IDS_FOR_TOGGLE[id]?.forEach((layerId) => {
              if (map.getLayer(layerId)) map.removeLayer(layerId)
            })
            const srcId = SOURCE_ID_FOR_TOGGLE[id]
            if (srcId && map.getSource(srcId)) map.removeSource(srcId)
            state.loaded.delete(id)
          }
        }
      }

      // For each managed layer: load on first activation, set visibility
      for (const id of MANAGED_IDS) {
        const wanted = activeIds.has(id)
        // After a basemap setStyle the map may have wiped our source/layers
        // while our stateRef still says "loaded". Detect by probing the source.
        const srcId = SOURCE_ID_FOR_TOGGLE[id]
        const sourceExists = srcId ? !!map.getSource(srcId) : true
        const reallyLoaded = state.loaded.has(id) && sourceExists
        if (state.loaded.has(id) && !sourceExists) {
          // Style was swapped — drop our memory of this layer so we re-add it
          state.loaded.delete(id)
        }
        if (wanted && !reallyLoaded && !state.loading.has(id)) {
          state.loading.add(id)
          loadLayer(id, map, activeDate).then(() => {
            state.loading.delete(id)
            // Bail out if Bangkok mode was torn down while the fetch was in
            // flight — the cleanup already ran; never re-show stale layers.
            if (!bangkokModeRef.current) return
            state.loaded.add(id)
            setVisibility(map, id, activeIdsRef.current.has(id))
            if (id === 'pm25-stations' && !state.wiredPopups.has('pm25')) {
              state.popups.push(wirePm25Popup(map))
              state.wiredPopups.add('pm25')
            }
            if (id === 'itic-incidents' && !state.wiredPopups.has('itic-incidents')) {
              state.popups.push(wireIticPopup(map))
              state.wiredPopups.add('itic-incidents')
            }
            if (id === 'water-level' && !state.wiredPopups.has('water-level')) {
              state.popups.push(wireCanalPopup(map))
              state.wiredPopups.add('water-level')
            }
            if (id === 'traffy-issues' && !state.wiredPopups.has('traffy')) {
              state.popups.push(wireTraffyPopup(map))
              state.wiredPopups.add('traffy')
            }
            if (id === 'districts' && !state.wiredPopups.has('districts')) {
              state.popups.push(wireDistrictPopup(map, onDistrictClickRef))
              state.wiredPopups.add('districts')
            }
            if (id === 'airbnb-density' && !state.wiredPopups.has('airbnb')) {
              state.popups.push(wireAirbnbPopup(map))
              state.wiredPopups.add('airbnb')
            }
            if (id === 'historical-events' && !state.wiredPopups.has('historical-events')) {
              state.popups.push(wireHistoricalEventsPopup(map))
              state.wiredPopups.add('historical-events')
            }
          }).catch((err) => {
            state.loading.delete(id)
            console.warn(`[bangkok-layers] failed to load ${id}:`, err)
          })
        } else if (reallyLoaded) {
          setVisibility(map, id, wanted)
        }
      }
    }

    // `idle`, not `load`: load fires once per map, so a layer switched on while
    // tiles were still arriving waited for an event that never came again.
    if (map.isStyleLoaded()) reconcile()
    else map.once('idle', reconcile)

    // Re-reconcile after setStyle swaps (basemap switching via insights).
    // 'style.load' fires when MapLibre finishes applying a new style.
    const onStyleLoad = () => {
      // Layer-scoped map.on('click', layerId, …) handlers persist across
      // setStyle, so keep the wired registry — re-wiring would stack popups.
      reconcile()
    }
    map.on('style.load', onStyleLoad)
    return () => { map.off('idle', reconcile); map.off('style.load', onStyleLoad) }
  }, [map, activeIds, bangkokMode, activeDate])

  // Update district highlight when selection changes
  useEffect(() => {
    if (!map || !bangkokMode) return
    const hl = map.getLayer('ly-districts-highlight')
    if (!hl) return
    if (selectedDistrictId) {
      map.setFilter('ly-districts-highlight', ['==', ['get', 'name_th'], selectedDistrictId])
      map.setPaintProperty('ly-districts-highlight', 'line-opacity', 1)
    } else {
      map.setFilter('ly-districts-highlight', ['==', ['get', 'name_th'], ''])
      map.setPaintProperty('ly-districts-highlight', 'line-opacity', 0)
    }
  }, [map, bangkokMode, selectedDistrictId])
}

// ── Layer ID maps ─────────────────────────────────────────────────────────

const MANAGED_IDS = ['pm25-stations', 'pm25-heatmap', 'aqi-live', 'air4thai-stations', 'waqi-stations', 'openaq-stations', 'fires-gistda', 'fires-firms', 'floods-historical', 'floods', 'districts', 'owm-weather', 'rail', 'gtfs-transit-live', 'gibs-aod', 'sat-true-color', 'sat-night-lights', 'sat-surface-temp', 'sat-ndvi', 'sat-esri', 'sat-sentinel2', 'alphaearth-embeddings', 'sat-s5p-no2', 'sat-s5p-co', 'sat-s5p-so2', 'sat-ghsl-pop', 'dynamic-world', 'sentinel1-sar', 'landsat-thermal', 'longdo-basemap', 'longdo-traffic', 'itic-incidents', 'traffy-issues', 'traffy-heatmap', 'osm-emergency', 'osm-education', 'water-quality', 'water-level', 'earthquake-tmd', 'tomtom-traffic', 'tomtom-incidents', 'airbnb-density', 'historical-events']

// MapLibre source IDs (one per toggle)
const SOURCE_ID_FOR_TOGGLE: Record<string, string> = {
  'pm25-stations':    'src-pm25',
  'pm25-heatmap':     'src-pm25-heatmap',
  'aqi-live':         'src-aqi',
  'air4thai-stations':'src-air4thai',
  'waqi-stations':    'src-waqi',
  'openaq-stations':  'src-openaq',
  'fires-gistda':     'src-fires-gistda',
  'fires-firms':      'src-fires-firms',
  'floods-historical':'src-floods-historical',
  'floods':           'src-floods',
  'districts':        'src-districts',
  'owm-weather':      'src-owm-weather',
  'rail':             'src-rail',
  'gtfs-transit-live':'src-gtfs',
  'gibs-aod':         'src-gibs-aod',
  'sat-true-color':   'src-sat-true-color',
  'sat-night-lights': 'src-sat-night-lights',
  'sat-surface-temp': 'src-sat-surface-temp',
  'sat-ndvi':         'src-sat-ndvi',
  'sat-esri':         'src-sat-esri',
  'sat-sentinel2':    'src-sat-sentinel2',
  'alphaearth-embeddings': 'src-alphaearth',
  'sat-s5p-no2':      'src-s5p-no2',
  'sat-s5p-co':       'src-s5p-co',
  'sat-s5p-so2':      'src-s5p-so2',
  'sat-ghsl-pop':     'src-ghsl-pop',
  'dynamic-world':    'src-dynamic-world',
  'sentinel1-sar':    'src-sentinel1',
  'landsat-thermal':  'src-landsat-thermal',
  'longdo-basemap':   'src-longdo',
  'longdo-traffic':   'src-itic-traffic',
  'itic-incidents':   'src-itic-events',
  'traffy-issues':    'src-traffy',
  'traffy-heatmap':   'src-traffy-heatmap',
  'osm-emergency':    'src-osm-emergency',
  'osm-education':    'src-osm-education',
  'water-quality':    'src-water-quality',
  'water-level':      'src-water-level',
  'earthquake-tmd':   'src-earthquake-tmd',
  'tomtom-traffic':   'src-tomtom-traffic',
  'tomtom-incidents': 'src-tomtom-incidents',
  'airbnb-density':   'src-airbnb',
  'historical-events':'src-historical-events',
}

// MapLibre layer IDs (one toggle may add multiple layers — e.g. rail = lines + dots + labels)
const LAYER_IDS_FOR_TOGGLE: Record<string, string[]> = {
  'pm25-stations':    ['ly-pm25'],
  'pm25-heatmap':     ['ly-pm25-heatmap'],
  'aqi-live':         ['ly-aqi'],
  'air4thai-stations':['ly-air4thai'],
  'waqi-stations':    ['ly-waqi-fill', 'ly-waqi-label'],
  'openaq-stations':  ['ly-openaq-fill', 'ly-openaq-label'],
  'fires-gistda':     ['ly-fires-gistda'],
  'fires-firms':      ['ly-fires-firms'],
  'floods-historical':['ly-floods-historical'],
  'floods':           ['ly-floods'],
  'districts':        ['ly-districts-fill', 'ly-districts-line', 'ly-districts-label', 'ly-districts-highlight'],
  'owm-weather':      ['ly-owm-weather'],
  'rail':             ['ly-rail-line', 'ly-rail-dots', 'ly-rail-labels'],
  'gtfs-transit-live':['ly-gtfs-dots', 'ly-gtfs-labels'],
  'gibs-aod':         ['ly-gibs-aod'],
  'sat-true-color':   ['ly-sat-true-color'],
  'sat-night-lights': ['ly-sat-night-lights'],
  'sat-surface-temp': ['ly-sat-surface-temp'],
  'sat-ndvi':         ['ly-sat-ndvi'],
  'sat-esri':         ['ly-sat-esri'],
  'sat-sentinel2':    ['ly-sat-sentinel2'],
  'alphaearth-embeddings': ['ly-alphaearth'],
  'sat-s5p-no2':      ['ly-s5p-no2'],
  'sat-s5p-co':       ['ly-s5p-co'],
  'sat-s5p-so2':      ['ly-s5p-so2'],
  'sat-ghsl-pop':     ['ly-ghsl-pop'],
  'dynamic-world':    ['ly-dynamic-world'],
  'sentinel1-sar':    ['ly-sentinel1'],
  'landsat-thermal':  ['ly-landsat-thermal'],
  'longdo-basemap':   ['ly-longdo'],
  'longdo-traffic':   ['ly-itic-traffic'],
  'itic-incidents':   ['ly-itic-events'],
  'traffy-issues':    ['ly-traffy-issues', 'ly-traffy-clusters', 'ly-traffy-cluster-count'],
  'traffy-heatmap':   ['ly-traffy-heatmap'],
  'osm-emergency':    ['ly-osm-emergency', 'ly-osm-emergency-label'],
  'osm-education':    ['ly-osm-education'],
  'water-quality':    ['ly-water-quality'],
  'water-level':      ['ly-water-level'],
  'earthquake-tmd':   ['ly-earthquake-tmd', 'ly-earthquake-tmd-pulse'],
  'tomtom-traffic':   ['ly-tomtom-traffic'],
  'tomtom-incidents': ['ly-tomtom-incidents'],
  'airbnb-density':   ['ly-airbnb-density', 'ly-airbnb-clusters', 'ly-airbnb-cluster-count'],
  'historical-events':['ly-historical-events-halo', 'ly-historical-events-core'],
}

function setVisibility(map: MapLibre, toggleId: string, visible: boolean) {
  const layerIds = LAYER_IDS_FOR_TOGGLE[toggleId]
  if (!layerIds) return
  for (const lid of layerIds) {
    if (map.getLayer(lid)) {
      map.setLayoutProperty(lid, 'visibility', visible ? 'visible' : 'none')
    }
  }
}

// ── Layer loaders ─────────────────────────────────────────────────────────

async function loadLayer(id: string, map: MapLibre, activeDate: string) {
  switch (id) {
    case 'pm25-stations':    return addPm25Stations(map)
    case 'pm25-heatmap':     return addPm25Heatmap(map)
    case 'aqi-live':         return addAQILive(map)
    case 'air4thai-stations':return addAir4ThaiStations(map)
    case 'waqi-stations':    return addWAQIStations(map)
    case 'openaq-stations':  return addOpenAQStations(map)
    case 'fires-gistda':     return addGistdaFires(map)
    case 'fires-firms':      return addFirmsFires(map)
    case 'floods-historical':return addHistoricalFloods(map)
    case 'floods':           return addFloods(map)
    case 'districts':        return addDistricts(map)
    case 'owm-weather':      return addOWMWeather(map)
    case 'rail':             return addRail(map)
    case 'gtfs-transit-live':return addGTFSTransit(map)
    case 'gibs-aod':         return addGibsAod(map, activeDate)
    case 'sat-true-color':   return addSatTrueColor(map, activeDate)
    case 'sat-night-lights': return addSatNightLights(map, activeDate)
    case 'sat-surface-temp': return addSatSurfaceTemp(map, activeDate)
    case 'sat-ndvi':         return addSatNdvi(map, activeDate)
    case 'sat-esri':         return addSatEsri(map)
    case 'sat-sentinel2':    return addSatSentinel2(map)
    case 'alphaearth-embeddings': return addAlphaEarth(map, activeDate)
    case 'sat-s5p-no2':      return addS5P_NO2(map, activeDate)
    case 'sat-s5p-co':       return addS5P_CO(map, activeDate)
    case 'sat-s5p-so2':      return addS5P_SO2(map, activeDate)
    case 'sat-ghsl-pop':     return addGHSL_Pop(map, activeDate)
    case 'dynamic-world':    return addDynamicWorld(map, activeDate)
    case 'sentinel1-sar':    return addSentinel1Sar(map, activeDate)
    case 'landsat-thermal':  return addLandsatThermal(map, activeDate)
    case 'longdo-basemap':   return addLongdoBasemap(map)
    case 'longdo-traffic':   return addIticTraffic(map)
    case 'itic-incidents':   return addIticIncidents(map)
    case 'traffy-issues':    return addTraffyIssues(map)
    case 'traffy-heatmap':   return addTraffyHeatmap(map)
    case 'osm-emergency':    return addOsmEmergency(map)
    case 'osm-education':    return addOsmEducation(map)
    case 'water-quality':    return addWaterQuality(map)
    case 'water-level':      return addWaterLevel(map)
    case 'earthquake-tmd':   return addEarthquakeTmd(map)
    case 'tomtom-traffic':   return addTomtomTraffic(map)
    case 'tomtom-incidents': return addTomtomIncidents(map)
    case 'airbnb-density':   return addAirbnbDensity(map)
    case 'historical-events':return addHistoricalEvents(map)
  }
}

/** Helper for any NASA GIBS raster product. Inserts BELOW data layers when
 *  possible — satellite is ground truth, not annotation. */
function addRasterLayer(
  map: MapLibre,
  opts: { sourceId: string; layerId: string; tiles: string; maxzoom: number; opacity: number },
) {
  map.addSource(opts.sourceId, {
    type: 'raster',
    tiles: [opts.tiles],
    tileSize: 256,
    maxzoom: opts.maxzoom,
  })
  // Insert below the first data layer (districts/rail/etc.) so ground sits
  // beneath annotations. If none of those exist yet, append normally.
  const groundAnchor = [SCENE_FLOOR, 'ly-districts-fill', 'ly-rail-line', 'ly-pm25', 'ly-aqi', PLACE_NAMES[0]].find(
    (id) => map.getLayer(id),
  )
  map.addLayer(
    {
      id: opts.layerId,
      type: 'raster',
      source: opts.sourceId,
      paint: { 'raster-opacity': opts.opacity },
      layout: { 'visibility': 'none' },
    },
    groundAnchor,
  )
}

async function addSatTrueColor(map: MapLibre, activeDate?: string) {
  addRasterLayer(map, {
    sourceId: 'src-sat-true-color',
    layerId:  'ly-sat-true-color',
    tiles:    gibsTrueColorTiles(activeDate),
    maxzoom:  9,
    opacity:  0.85,
  })
}

async function addSatNightLights(map: MapLibre, activeDate?: string) {
  addRasterLayer(map, {
    sourceId: 'src-sat-night-lights',
    layerId:  'ly-sat-night-lights',
    tiles:    gibsNightLightsTiles(activeDate),
    maxzoom:  8,
    opacity:  0.95,
  })
}

async function addSatSurfaceTemp(map: MapLibre, activeDate?: string) {
  addRasterLayer(map, {
    sourceId: 'src-sat-surface-temp',
    layerId:  'ly-sat-surface-temp',
    tiles:    gibsLstTiles(activeDate),
    maxzoom:  7,
    opacity:  0.7,
  })
}

async function addSatNdvi(map: MapLibre, activeDate?: string) {
  addRasterLayer(map, {
    sourceId: 'src-sat-ndvi',
    layerId:  'ly-sat-ndvi',
    tiles:    gibsNdviTiles(activeDate),
    maxzoom:  9,
    opacity:  0.75,
  })
}

async function addGibsAod(map: MapLibre, activeDate?: string) {
  addRasterLayer(map, {
    sourceId: 'src-gibs-aod',
    layerId:  'ly-gibs-aod',
    tiles:    gibsAerosolTileTemplate(activeDate),
    maxzoom:  19,
    opacity:  1.0,
  })
}

async function addSatEsri(map: MapLibre) {
  addRasterLayer(map, {
    sourceId: 'src-sat-esri',
    layerId:  'ly-sat-esri',
    tiles:    esriWorldImageryTiles(),
    maxzoom:  19,
    opacity:  1.0,
  })
}

async function addSatSentinel2(map: MapLibre) {
  addRasterLayer(map, {
    sourceId: 'src-sat-sentinel2',
    layerId:  'ly-sat-sentinel2',
    tiles:    sentinel2CloudlessTiles(),
    maxzoom:  16,
    opacity:  1.0,
  })
}

async function addAlphaEarth(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('alphaearth', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-alphaearth',
    layerId:  'ly-alphaearth',
    tiles:    ee.tiles,
    maxzoom:  14,
    opacity:  0.9,
  })
}

async function addS5P_NO2(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('s5p-no2', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-s5p-no2',
    layerId:  'ly-s5p-no2',
    tiles:    ee.tiles,
    maxzoom:  12,
    opacity:  0.85,
  })
}

async function addS5P_CO(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('s5p-co', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-s5p-co',
    layerId:  'ly-s5p-co',
    tiles:    ee.tiles,
    maxzoom:  12,
    opacity:  0.85,
  })
}

async function addS5P_SO2(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('s5p-so2', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-s5p-so2',
    layerId:  'ly-s5p-so2',
    tiles:    ee.tiles,
    maxzoom:  12,
    opacity:  0.85,
  })
}

async function addGHSL_Pop(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('ghsl-pop', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-ghsl-pop',
    layerId:  'ly-ghsl-pop',
    tiles:    ee.tiles,
    maxzoom:  14,
    opacity:  0.75,
  })
}

async function addLongdoBasemap(map: MapLibre) {
  // Skip silently if no key — toggle is harmless rather than throwing
  if (!longdoKeyAvailable()) return
  addRasterLayer(map, {
    sourceId: 'src-longdo',
    layerId:  'ly-longdo',
    tiles:    longdoBasemapTiles(),
    maxzoom:  18,
    opacity:  1.0,   // full coverage — meant to replace UNL basemap visually
  })
}

async function addPm25Stations(map: MapLibre) {
  const data = await bangkokAQIStations()
  map.addSource('src-pm25', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-pm25',
    type: 'circle',
    source: 'src-pm25',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 6, 14, 14],
      'circle-color': [
        'match', ['get', 'level'],
        'good', PM25_COLORS.good,
        'moderate', PM25_COLORS.moderate,
        'sensitive', PM25_COLORS.sensitive,
        'unhealthy', PM25_COLORS.unhealthy,
        'hazardous', PM25_COLORS.hazardous,
        PM25_COLORS['—'],
      ],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.92,
    },
  })
  map.getCanvas().style.cursor = ''
}

async function addPm25Heatmap(map: MapLibre) {
  // Share the GISTDA stations data — interpolated continuous surface.
  // MapLibre's heatmap kernel does Gaussian density weighting; we feed pm25
  // values as the intensity so high-PM2.5 stations radiate stronger.
  const data = await bangkokAQIStations()
  map.addSource('src-pm25-heatmap', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-pm25-heatmap',
    type: 'heatmap',
    source: 'src-pm25-heatmap',
    paint: {
      // Weight per station — normalised so PM2.5=150 saturates the kernel
      'heatmap-weight': [
        'interpolate', ['linear'], ['get', 'pm25'],
        0, 0,
        25, 0.25,
        50, 0.55,
        90, 0.8,
        150, 1,
      ],
      // Kernel intensity grows with zoom so it stays readable city-wide and district-wide
      'heatmap-intensity': [
        'interpolate', ['linear'], ['zoom'],
        8, 0.6,
        11, 1.0,
        14, 2.5,
      ],
      // Color ramp aligned with Thai PCD bands — transparent → green → yellow → orange → red → maroon
      'heatmap-color': [
        'interpolate', ['linear'], ['heatmap-density'],
        0,    'rgba(0,0,0,0)',
        0.15, 'rgba(139,195,74,0.45)',
        0.35, 'rgba(253,216,53,0.55)',
        0.55, 'rgba(251,140,0,0.65)',
        0.75, 'rgba(229,57,53,0.75)',
        0.95, 'rgba(126,0,35,0.85)',
      ],
      // Radius widens with zoom so the kernel covers the right ground area
      'heatmap-radius': [
        'interpolate', ['linear'], ['zoom'],
        8, 18,
        11, 42,
        14, 80,
      ],
      'heatmap-opacity': [
        'interpolate', ['linear'], ['zoom'],
        8, 0.7,
        14, 0.55,
      ],
    },
  })
}

async function addWAQIStations(map: MapLibre) {
  // Different sensor network from GISTDA — distinguished by hexagon-shaped
  // markers (square rotated) and AQI bands (US scale), not Thai PM2.5 bands.
  // Returns empty FC silently if VITE_WAQI_TOKEN not set; layer stays mounted.
  const data = await bangkokWAQIStations()
  map.addSource('src-waqi', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-waqi-fill',
    type: 'circle',
    source: 'src-waqi',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 12],
      'circle-color': [
        'match', ['get', 'level'],
        'good',                AQI_COLORS.good,
        'moderate',            AQI_COLORS.moderate,
        'unhealthy-sensitive', AQI_COLORS['unhealthy-sensitive'],
        'unhealthy',           AQI_COLORS.unhealthy,
        'very-unhealthy',      AQI_COLORS['very-unhealthy'],
        'hazardous',           AQI_COLORS.hazardous,
        AQI_COLORS['—'],
      ],
      'circle-stroke-color': '#58a6ff',  // cyan ring to distinguish from GISTDA orange
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.85,
    },
    layout: { 'visibility': 'none' },
  })
  map.addLayer({
    id: 'ly-waqi-label',
    type: 'symbol',
    source: 'src-waqi',
    minzoom: 11,
    layout: {
      'text-field': ['to-string', ['get', 'aqi']],
      'text-size': 10,
      'text-font': ['Fira GO Regular'],
      'text-offset': [0, -1.3],
      'visibility': 'none',
    },
    paint: {
      'text-color': '#58a6ff',
      'text-halo-color': '#04060b',
      'text-halo-width': 1.5,
    },
  })
}

async function addAQILive(map: MapLibre) {
  const aqi = await bangkokAQI()
  // Render a single centered dot with AQI color
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [100.5018, 13.7563] },
      properties: {
        usAqi: aqi.usAqi,
        level: aqi.level,
        pm25: aqi.pm25,
        pm10: aqi.pm10,
        no2: aqi.no2,
        o3: aqi.o3,
        so2: aqi.so2,
        co: aqi.co,
      },
    }],
  }
  map.addSource('src-aqi', { type: 'geojson', data: fc, generateId: true })
  map.addLayer({
    id: 'ly-aqi',
    type: 'circle',
    source: 'src-aqi',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 20, 14, 60],
      'circle-color': [
        'match', ['get', 'level'],
        'good', AQI_COLORS.good,
        'moderate', AQI_COLORS.moderate,
        'unhealthy-sensitive', AQI_COLORS['unhealthy-sensitive'],
        'unhealthy', AQI_COLORS.unhealthy,
        'very-unhealthy', AQI_COLORS['very-unhealthy'],
        'hazardous', AQI_COLORS.hazardous,
        AQI_COLORS['—'],
      ],
      'circle-opacity': 0.25,
      'circle-stroke-color': [
        'match', ['get', 'level'],
        'good', AQI_COLORS.good,
        'moderate', AQI_COLORS.moderate,
        'unhealthy-sensitive', AQI_COLORS['unhealthy-sensitive'],
        'unhealthy', AQI_COLORS.unhealthy,
        'very-unhealthy', AQI_COLORS['very-unhealthy'],
        'hazardous', AQI_COLORS.hazardous,
        AQI_COLORS['—'],
      ],
      'circle-stroke-width': 2,
    },
  })
}

async function addGistdaFires(map: MapLibre) {
  const data = await thailandFires24h()
  map.addSource('src-fires-gistda', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-fires-gistda',
    type: 'circle',
    source: 'src-fires-gistda',
    paint: {
      'circle-radius': 4,
      'circle-color': '#ff7043',
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 0.5,
      'circle-opacity': 0.85,
    },
    layout: { 'visibility': 'none' },
  })
}

async function addFirmsFires(map: MapLibre) {
  const data = await firmsThailand24h()
  map.addSource('src-fires-firms', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-fires-firms',
    type: 'circle',
    source: 'src-fires-firms',
    paint: {
      'circle-radius': 3,
      'circle-color': '#d32f2f',
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 0.5,
      'circle-opacity': 0.9,
    },
    layout: { 'visibility': 'none' },
  })
}

async function addHistoricalFloods(map: MapLibre) {
  const data = await bangkokHistoricalFloods()
  map.addSource('src-floods-historical', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-floods-historical',
    type: 'fill',
    source: 'src-floods-historical',
    paint: {
      'fill-color': 'rgba(25, 50, 180, 0.14)',
      'fill-outline-color': 'rgba(80, 110, 230, 0.4)',
    },
    layout: { 'visibility': 'none' },
  })
}

async function addFloods(map: MapLibre) {
  const data = await centralFloods()
  map.addSource('src-floods', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-floods',
    type: 'fill',
    source: 'src-floods',
    paint: {
      'fill-color': '#2962ff',
      'fill-opacity': 0.3,
      'fill-outline-color': '#2962ff',
    },
    layout: { 'visibility': 'none' },
  })
}

async function addDistricts(map: MapLibre) {
  // Parallel fetch — all cached, no double-HTTP
  const [khetResult, traffyResult, pm25Result] = await Promise.all([
    loadBangkokKhet().catch((): null => null),
    fetchTraffyGeoJSON(500).catch((): null => null),
    bangkokPm25Live().catch((): null => null),
  ])

  // Count active Traffy tickets per district (Thai name key, strip เขต prefix)
  const counts: Record<string, number> = {}
  for (const f of (traffyResult?.features ?? [])) {
    const d = ((f.properties?.district as string) ?? '').replace(/^เขต/, '').trim()
    if (d) counts[d] = (counts[d] ?? 0) + 1
  }

  // City-wide air risk → numeric score
  const airRisk = pm25Result ? pm25ToRisk(pm25Result.pm25) : 'good'
  const airScore = ({ good: 0, moderate: 1, high: 2, critical: 3 } as Record<string, number>)[airRisk] ?? 0
  const pm25Value = pm25Result?.pm25 ?? 0

  // Compute vulnerability scores per district
  const maxCount = Math.max(1, ...Object.values(counts))

  // Inject per-khet risk_level + vulnerability score
  const LEVELS = ['good', 'moderate', 'high', 'critical'] as const
  const features = (khetResult?.features ?? []).map((f) => {
    const th = ((f.properties?.name_th as string) ?? '').trim()
    const count = counts[th] ?? 0
    const civicScore = count >= 200 ? 3 : count >= 50 ? 2 : count >= 5 ? 1 : 0
    const score = Math.max(airScore, civicScore)

    // Vulnerability Index: composite of multiple stressors (0-100)
    const civicDensity = Math.min(25, (count / Math.max(maxCount, 50)) * 25)
    const airQuality = Math.min(25, (pm25Value / 100) * 25)
    const heatExposure = pm25Value > 50 ? 15 : pm25Value > 25 ? 8 : 3
    const floodRisk = count >= 50 ? 15 : count >= 10 ? 8 : 3
    const emergencyAccess = 10 // baseline; would need OSM POI count per district
    const vulnScore = Math.round(civicDensity + airQuality + heatExposure + floodRisk + emergencyAccess)

    return {
      ...f,
      properties: {
        ...f.properties,
        // Green needs both readings; with one missing it is grey.
        risk_level: score > 0 || (traffyResult && pm25Result) ? LEVELS[score] : 'unknown',
        complaint_count: traffyResult ? count : null,
        vulnerability_score: vulnScore,
        vulnerability_level: vulnScore >= 70 ? 'critical' : vulnScore >= 50 ? 'high' : vulnScore >= 30 ? 'moderate' : 'good',
        population: 0,
      },
    }
  })

  const data = { type: 'FeatureCollection' as const, features }
  map.addSource('src-districts', { type: 'geojson', data, generateId: true })

  // Data-driven fill — each khet shows its own status colour
  map.addLayer({
    id: 'ly-districts-fill',
    type: 'fill',
    source: 'src-districts',
    paint: {
      'fill-color': [
        'match', ['get', 'risk_level'],
        'moderate', RISK_FILL.moderate,
        'high',     RISK_FILL.high,
        'critical', RISK_FILL.critical,
        'good',     RISK_FILL.good,
        'rgba(158, 158, 158, 0.12)',
      ],
      'fill-opacity': 1,
    },
  })
  map.addLayer({
    id: 'ly-districts-line',
    type: 'line',
    source: 'src-districts',
    paint: {
      'line-color': [
        'match', ['get', 'risk_level'],
        'moderate', RISK_BORDER.moderate,
        'high',     RISK_BORDER.high,
        'critical', RISK_BORDER.critical,
        'good',     RISK_BORDER.good,
        '#9e9e9e',
      ],
      'line-width': 1.2,
      'line-opacity': 0.85,
    },
  })
  map.addLayer({
    id: 'ly-districts-highlight',
    type: 'line',
    source: 'src-districts',
    paint: {
      'line-color': '#f59e0b',
      'line-width': 3,
      'line-opacity': 0,
    },
    filter: ['==', ['get', 'name_th'], ''],
  })
  map.addLayer({
    id: 'ly-districts-label',
    maxzoom: 12.5, // closer in, the map's own place names say it
    type: 'symbol',
    source: 'src-districts',
    minzoom: 11,
    layout: {
      'text-field': ['get', 'name_en'],
      'text-size': 11,
      'text-font': ['Fira GO Regular'],
      'text-letter-spacing': 0.08,
      'text-transform': 'uppercase',
    },
    paint: {
      'text-color': '#f59e0b',
      'text-halo-color': '#0a0a0a',
      'text-halo-width': 1.5,
      'text-opacity': 0.85,
    },
  })
}

async function addRail(map: MapLibre) {
  const data = await loadBangkokRail()
  map.addSource('src-rail', { type: 'geojson', data, generateId: true })
  // Lines (filter to LineString features)
  map.addLayer({
    id: 'ly-rail-line',
    type: 'line',
    source: 'src-rail',
    filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#888'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 4],
      'line-opacity': 0.85,
    },
  })
  // Station dots
  map.addLayer({
    id: 'ly-rail-dots',
    type: 'circle',
    source: 'src-rail',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': ['case', ['get', 'interchange'], 5, 3],
      'circle-color': ['case', ['get', 'interchange'], '#f59e0b', '#f5f5f0'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
    },
  })
  // Labels
  map.addLayer({
    id: 'ly-rail-labels',
    type: 'symbol',
    source: 'src-rail',
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'interchange'], true]],
    minzoom: 12,
    layout: {
      'text-field': ['get', 'name'],
      'text-size': 10,
      'text-font': ['Fira GO Regular'],
      'text-offset': [0, 1],
      'text-anchor': 'top',
    },
    paint: {
      'text-color': '#f5f5f0',
      'text-halo-color': '#0a0a0a',
      'text-halo-width': 1.5,
    },
  })
}


/** iTIC-grade live traffic — Longdo's measured traffic tiles, the exact layer
 *  live.iticfoundation.org renders: coloured roads on a clear ground. */
async function addIticTraffic(map: MapLibre) {
  // async: the reconcile loop calls loadLayer(...).then(...) — every loader
  // must return a Promise or the chain throws and wedges the layer in loading.
  const tiles = longdoTrafficTiles()
  if (!tiles) return
  addRasterLayer(map, {
    sourceId: 'src-itic-traffic',
    layerId:  'ly-itic-traffic',
    tiles,
    maxzoom: 15,
    opacity: 0.95,
  })
}

/** Live iTIC / Longdo incidents — accidents, breakdowns, closures, diversions.
 *  The same feed as iTIC Live's incident rail (Thai + English). */
async function addIticIncidents(map: MapLibre) {
  const events = await fetchLongdoEvents()
  map.addSource('src-itic-events', { type: 'geojson', data: eventsToGeoJSON(events), generateId: true })
  map.addLayer({
    id: 'ly-itic-events',
    type: 'circle',
    source: 'src-itic-events',
    paint: {
      'circle-radius': [
        'case',
        ['in', ['get', 'kind'], ['literal', ['accident', 'roadclosed']]], 8,
        6,
      ],
      'circle-color': ['get', 'color'],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.92,
    },
  })
}

function wireIticPopup(map: MapLibre): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  map.on('click', 'ly-itic-events', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const props = f.properties ?? {}
    const coords = (f.geometry.coordinates as [number, number]).slice() as [number, number]
    const desc = String(props.description ?? '').slice(0, 260)
    const html = `
      <div class="popup-pm25">
        <div class="popup-station" style="color:${escape(String(props.color ?? '#fff'))}">${escape(String(props.kindTh ?? ''))} · ${escape(String(props.kind ?? '')).toUpperCase()}</div>
        <div class="popup-row"><span class="popup-val">${escape(String(props.title ?? ''))}</span></div>
        ${props.titleEn ? `<div class="popup-row popup-meta"><span>${escape(String(props.titleEn))}</span></div>` : ''}
        ${desc ? `<div class="popup-row popup-meta"><span>${escape(desc)}</span></div>` : ''}
        <div class="popup-row popup-meta"><span class="popup-label">WINDOW</span><span>${escape(String(props.start ?? ''))} → ${escape(String(props.stop ?? ''))}</span></div>
        <div class="popup-row popup-meta"><span class="popup-label">SOURCE</span><span>iTIC / Longdo Events</span></div>
      </div>`
    popup.setLngLat(coords).setHTML(html).addTo(map)
  })
  map.on('mouseenter', 'ly-itic-events', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-itic-events', () => { map.getCanvas().style.cursor = '' })
  return popup
}

function wireCanalPopup(map: MapLibre): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  const metres = (v: unknown) => (v == null ? 'none' : `${Number(v).toFixed(2)} m`)
  map.on('click', 'ly-water-level', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const p = f.properties ?? {}
    const read = new Date(Number(p.readAt))
    const when = Number.isNaN(read.getTime()) ? 'unknown' : read.toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    popup.setLngLat((f.geometry.coordinates as [number, number]).slice() as [number, number]).setHTML(`
      <div class="popup-pm25">
        <div class="popup-station">${escape(String(p.name))}${p.nameTH ? ` · ${escape(String(p.nameTH))}` : ''}</div>
        <div class="popup-row"><span class="popup-val" style="color:${escape(String(p.color))}">${p.status === 'silent' ? 'No current reading' : `${metres(p.level)}, ${escape(String(p.status))}`}</span></div>
        <div class="popup-row popup-meta"><span class="popup-label">ABOVE SEA LEVEL</span><span>alert ${metres(p.warning)}, critical ${metres(p.critical)}</span></div>
        <div class="popup-row popup-meta"><span class="popup-label">LAST HEARD</span><span>${when}</span></div>
        <div class="popup-row popup-meta"><span class="popup-label">SOURCE</span><span>Bangkok drainage department</span></div>
      </div>`).addTo(map)
  })
  map.on('mouseenter', 'ly-water-level', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-water-level', () => { map.getCanvas().style.cursor = '' })
  return popup
}

async function addTraffyIssues(map: MapLibre) {
  const data = await fetchTraffyGeoJSON(500)
  // Clustering dramatically reduces GPU geometry count when zoomed out.
  // At z<14 the map shows aggregated bubbles; at z>=14 it unpacks to points.
  map.addSource('src-traffy', {
    type: 'geojson',
    data,
    generateId: true,
    cluster: true,
    clusterMaxZoom: 13,
    clusterRadius: 45,
  })

  // Cluster bubble — size and colour scale with feature count
  map.addLayer({
    id: 'ly-traffy-clusters',
    type: 'circle',
    source: 'src-traffy',
    filter: ['has', 'point_count'],
    paint: {
      'circle-radius': [
        'step', ['get', 'point_count'],
        14,   // default radius
        10,  18,
        50,  24,
        200, 30,
      ],
      'circle-color': [
        'step', ['get', 'point_count'],
        '#6b7280',  // < 10
        10,  '#d97706',  // < 50
        50,  '#ef4444',  // < 200
        200, '#991b1b',  // 200+
      ],
      'circle-opacity': 0.85,
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
    },
  })

  // Cluster count label
  map.addLayer({
    id: 'ly-traffy-cluster-count',
    type: 'symbol',
    source: 'src-traffy',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': '{point_count_abbreviated}',
      'text-size': 11,
      'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
    },
    paint: {
      'text-color': '#ffffff',
    },
  })

  // Individual points at high zoom (unclustered)
  map.addLayer({
    id: 'ly-traffy-issues',
    type: 'circle',
    source: 'src-traffy',
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 4, 16, 8],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1,
      'circle-opacity': 0.9,
    },
  })
}

async function addTraffyHeatmap(map: MapLibre) {
  // Continuous density field over Traffy citizen reports — companion to
  // PM2.5 heatmap. Magenta/red palette to read distinctly from the
  // air-quality green→red ramp. Active tickets weight stronger than
  // resolved ones (state==='เสร็จสิ้น' is "completed" in Thai).
  const data = await fetchTraffyGeoJSON(500)
  map.addSource('src-traffy-heatmap', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-traffy-heatmap',
    type: 'heatmap',
    source: 'src-traffy-heatmap',
    paint: {
      'heatmap-weight': [
        'case',
        ['==', ['get', 'state'], 'เสร็จสิ้น'], 0.3,  // resolved — light weight
        1.0,                                          // active — full weight
      ],
      'heatmap-intensity': [
        'interpolate', ['linear'], ['zoom'],
        9, 0.7,
        12, 1.2,
        15, 3.0,
      ],
      // Magenta→amber→cyan ramp — distinct from PM2.5's green→red
      'heatmap-color': [
        'interpolate', ['linear'], ['heatmap-density'],
        0,    'rgba(0,0,0,0)',
        0.2,  'rgba(88,166,255,0.4)',     // cyan low
        0.45, 'rgba(168, 100, 220, 0.55)', // violet mid
        0.7,  'rgba(245, 158, 11, 0.75)',  // amber high
        0.95, 'rgba(229, 57, 53, 0.85)',   // red peak
      ],
      'heatmap-radius': [
        'interpolate', ['linear'], ['zoom'],
        9, 14,
        12, 36,
        15, 70,
      ],
      'heatmap-opacity': [
        'interpolate', ['linear'], ['zoom'],
        9, 0.7,
        15, 0.5,
      ],
    },
  })
}

// ── New layer loaders (Air4Thai, OSM, Thaiwater, Earthquake) ─────────────

async function addAir4ThaiStations(map: MapLibre) {
  const data = await fetchAir4ThaiGeoJSON()
  map.addSource('src-air4thai', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-air4thai',
    type: 'circle',
    source: 'src-air4thai',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 7, 14, 16],
      'circle-color': [
        'match', ['get', 'level'],
        'good',                AQI_COLORS.good,
        'moderate',            AQI_COLORS.moderate,
        'unhealthy-sensitive', AQI_COLORS['unhealthy-sensitive'],
        'unhealthy',           AQI_COLORS.unhealthy,
        'hazardous',           AQI_COLORS.hazardous,
        AQI_COLORS['—'],
      ],
      'circle-stroke-color': '#00e5ff', // cyan ring to distinguish from GISTDA
      'circle-stroke-width': 2,
      'circle-opacity': 0.9,
    },
  })
}

function announceOsmDegradation() {
  const message = takeOsmDegradedNotice()
  if (!message) return
  useToastStore.getState().addToast({
    type: 'warning',
    title: 'Places unavailable',
    message,
    duration: 7000,
  })
}

async function addOsmEmergency(map: MapLibre) {
  const data = await fetchOsmEmergency()
  announceOsmDegradation()
  map.addSource('src-osm-emergency', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-osm-emergency',
    type: 'circle',
    source: 'src-osm-emergency',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 14, 10],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  })
  // Labels at higher zoom
  map.addLayer({
    id: 'ly-osm-emergency-label',
    type: 'symbol',
    source: 'src-osm-emergency',
    minzoom: 13,
    layout: {
      'text-field': ['get', 'icon'],
      'text-size': 9,
      'text-font': ['Fira GO Regular'],
      'text-offset': [0, -1.2],
    },
    paint: {
      'text-color': '#f5f5f0',
      'text-halo-color': '#0a0a0a',
      'text-halo-width': 1.5,
    },
  })
}

async function addOsmEducation(map: MapLibre) {
  const data = await fetchOsmEducation()
  announceOsmDegradation()
  map.addSource('src-osm-education', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-osm-education',
    type: 'circle',
    source: 'src-osm-education',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 8],
      'circle-color': '#4caf50',
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1,
      'circle-opacity': 0.85,
    },
  })
}

async function addWaterQuality(map: MapLibre) {
  const data = await fetchWaterQualityGeoJSON()
  map.addSource('src-water-quality', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-water-quality',
    type: 'circle',
    source: 'src-water-quality',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 6, 14, 14],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  })
}

async function addWaterLevel(map: MapLibre) {
  let gauges = await fetchCanals()
  map.addSource('src-water-level', { type: 'geojson', data: canalGeoJSON(gauges), generateId: true })
  // Dots left alone would keep this minute's colours all day. With no fresh
  // answer the old readings age out and turn grey.
  const source = map.getSource('src-water-level') as import('maplibre-gl').GeoJSONSource
  const current = () => { try { return map.getSource('src-water-level') === source } catch { return false } }
  const timer = setInterval(async () => {
    if (!current()) { clearInterval(timer); return }
    gauges = await fetchCanals().catch(() => asOf(gauges))
    if (current()) source.setData(canalGeoJSON(gauges))
  }, 5 * 60_000)
  map.addLayer({
    id: 'ly-water-level',
    type: 'circle',
    source: 'src-water-level',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 14, 12],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  })
}

async function addEarthquakeTmd(map: MapLibre) {
  const data = await fetchEarthquakeGeoJSON()
  map.addSource('src-earthquake-tmd', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-earthquake-tmd',
    type: 'circle',
    source: 'src-earthquake-tmd',
    paint: {
      'circle-radius': [
        'interpolate', ['linear'], ['get', 'magnitude'],
        3, 4,
        4, 8,
        5, 14,
        6, 22,
        7, 34,
      ],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 1,
      'circle-opacity': 0.9,
    },
    layout: { 'visibility': 'none' },
  })
  // Pulse animation for events felt in Bangkok
  map.addLayer({
    id: 'ly-earthquake-tmd-pulse',
    type: 'circle',
    source: 'src-earthquake-tmd',
    filter: ['==', ['get', 'feltInBangkok'], true],
    paint: {
      'circle-radius': [
        'interpolate', ['linear'], ['get', 'magnitude'],
        3, 8,
        4, 16,
        5, 28,
        6, 42,
        7, 60,
      ],
      'circle-color': 'transparent',
      'circle-stroke-color': '#e53935',
      'circle-stroke-width': 1,
      'circle-stroke-opacity': 0.4,
    },
    layout: { 'visibility': 'none' },
  })
}

async function addTomtomTraffic(map: MapLibre) {
  const flow = await fetchBangkokTrafficFlow()
  if (flow.length === 0 && !tomtomKeyAvailable()) return
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: flow.map((f) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [f.lng, f.lat] as [number, number] },
      properties: {
        currentSpeed: f.currentSpeed,
        freeFlowSpeed: f.freeFlowSpeed,
        congestionLevel: f.congestionLevel,
        confidence: f.confidence,
        roadClosure: f.roadClosure,
        // Color by congestion: green (free) → yellow → red (jammed)
        color: f.roadClosure ? '#7e0023'
          : f.congestionLevel > 0.7 ? '#e53935'
          : f.congestionLevel > 0.4 ? '#fb8c00'
          : f.congestionLevel > 0.2 ? '#fdd835'
          : '#8bc34a',
      },
    })),
  }
  map.addSource('src-tomtom-traffic', { type: 'geojson', data: fc, generateId: true })
  map.addLayer({
    id: 'ly-tomtom-traffic',
    type: 'circle',
    source: 'src-tomtom-traffic',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 8, 14, 20],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.85,
    },
  })
}

async function addTomtomIncidents(map: MapLibre) {
  const data = await fetchTrafficIncidentGeoJSON()
  map.addSource('src-tomtom-incidents', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-tomtom-incidents',
    type: 'circle',
    source: 'src-tomtom-incidents',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 14, 12],
      'circle-color': ['coalesce', ['get', 'color'], '#9e9e9e'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.9,
    },
  })
}

async function addAirbnbDensity(map: MapLibre) {
  const data = await fetchAirbnbGeoJSON()
  map.addSource('src-airbnb', {
    type: 'geojson',
    data,
    generateId: true,
    cluster: true,
    clusterMaxZoom: 14,
    clusterRadius: 50,
  })

  // Cluster bubble — size and colour scale with feature count (Airbnb pink/coral branding)
  map.addLayer({
    id: 'ly-airbnb-clusters',
    type: 'circle',
    source: 'src-airbnb',
    filter: ['has', 'point_count'],
    paint: {
      'circle-radius': [
        'step', ['get', 'point_count'],
        14,   // default radius
        20,  18,
        100, 24,
        500, 30,
      ],
      'circle-color': [
        'step', ['get', 'point_count'],
        '#ffccd0',  // <20
        20,  '#ff99a0',  // <100
        100, '#ff5a5f',  // <500
        500, '#bd1e24',  // 500+
      ],
      'circle-opacity': 0.8,
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1.5,
    },
  })

  // Cluster count label
  map.addLayer({
    id: 'ly-airbnb-cluster-count',
    type: 'symbol',
    source: 'src-airbnb',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': '{point_count_abbreviated}',
      'text-size': 11,
      'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
    },
    paint: {
      'text-color': '#111827',
    },
  })

  // Individual points at high zoom (unclustered)
  map.addLayer({
    id: 'ly-airbnb-density',
    type: 'circle',
    source: 'src-airbnb',
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 8],
      'circle-color': ['coalesce', ['get', 'color'], '#ff5a5f'],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': 1,
      'circle-opacity': 0.85,
    },
  })
}

async function addHistoricalEvents(map: MapLibre) {
  const data = bangkokHistoricalEventsGeoJSON()
  map.addSource('src-historical-events', { type: 'geojson', data })

  // Pulsing halo — references the carbon-saturation hypothesis: heat-events
  // leave persistent particulate signatures we expect to align with aerosol.
  // Sized to stay readable across all zooms (z6 → z18) since the AEROSOL AS
  // WITNESS stack reads at z8 while flood-cause reads at z11.
  map.addLayer({
    id: 'ly-historical-events-halo',
    type: 'circle',
    source: 'src-historical-events',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 10, 10, 18, 14, 32],
      'circle-color': ['coalesce', ['get', 'color'], '#e53935'],
      'circle-opacity': 0.22,
      'circle-stroke-width': 1.5,
      'circle-stroke-color': ['coalesce', ['get', 'color'], '#e53935'],
      'circle-stroke-opacity': 0.7,
    },
  })

  // Inner solid dot — exact location marker. Bright white core for contrast
  // against any basemap (satellite / aerosol / dark vector).
  map.addLayer({
    id: 'ly-historical-events-core',
    type: 'circle',
    source: 'src-historical-events',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 10, 6, 14, 9],
      'circle-color': ['coalesce', ['get', 'color'], '#e53935'],
      'circle-stroke-width': 1.5,
      'circle-stroke-color': '#ffffff',
      'circle-opacity': 1,
    },
  })

}

// ── Popup wiring ──────────────────────────────────────────────────────────

function wirePm25Popup(map: MapLibre): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  map.on('click', 'ly-pm25', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const props = f.properties ?? {}
    const coords = (f.geometry.coordinates as [number, number]).slice() as [number, number]
    const html = `
      <div class="popup-pm25">
        <div class="popup-station">${escape(String(props.st_name ?? 'Station'))}</div>
        <div class="popup-row"><span class="popup-label">PM2.5</span><span class="popup-val">${Number(props.pm25 ?? 0).toFixed(1)} <span class="popup-unit">µg/m³</span></span></div>
        <div class="popup-row"><span class="popup-label">LEVEL</span><span class="popup-val">${String(props.level ?? '—').toUpperCase()}</span></div>
        <div class="popup-row popup-meta"><span class="popup-label">AS OF</span><span>${String(props.acq_date ?? '—')} ${String(props.acq_time ?? '')}</span></div>
      </div>`
    popup.setLngLat(coords).setHTML(html).addTo(map)
  })
  map.on('mouseenter', 'ly-pm25', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-pm25', () => { map.getCanvas().style.cursor = '' })
  return popup
}

function wireTraffyPopup(map: MapLibre): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  map.on('click', 'ly-traffy-issues', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const props = f.properties ?? {}
    const coords = (f.geometry.coordinates as [number, number]).slice() as [number, number]
    const state = String(props.state ?? '—')
    const type = String(props.type ?? '—')
    const addr = String(props.address ?? '—')
    const ts = String(props.timestamp ?? '').slice(0, 16).replace('T', ' ')
    const summary = String(props.ai_summary ?? '')
    const html = `
      <div class="popup-traffy">
        <div class="popup-traffy-type">${escape(type)}</div>
        <div class="popup-traffy-state" data-state="${escape(state)}">${escape(state)}</div>
        <div class="popup-traffy-addr">${escape(addr)}</div>
        ${summary ? `<div class="popup-traffy-summary">${escape(summary)}</div>` : ''}
        <div class="popup-row popup-meta"><span class="popup-label">REPORTED</span><span>${escape(ts)}</span></div>
      </div>`
    popup.setLngLat(coords).setHTML(html).addTo(map)
  })
  map.on('mouseenter', 'ly-traffy-issues', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-traffy-issues', () => { map.getCanvas().style.cursor = '' })

  // Click on clusters to zoom in
  map.on('click', 'ly-traffy-clusters', (e) => {
    const features = map.queryRenderedFeatures(e.point, { layers: ['ly-traffy-clusters'] })
    const f = features[0]
    if (!f || f.geometry.type !== 'Point') return
    const clusterId = f.properties.cluster_id
    const src = map.getSource('src-traffy') as any
    if (src && typeof src.getClusterExpansionZoom === 'function') {
      src.getClusterExpansionZoom(clusterId, (err: any, zoom: number) => {
        if (!err && typeof zoom === 'number') {
          const coords = (f.geometry as any).coordinates as [number, number]
          map.easeTo({ center: coords, zoom: zoom + 0.5 })
        }
      })
    }
  })
  map.on('mouseenter', 'ly-traffy-clusters', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-traffy-clusters', () => { map.getCanvas().style.cursor = '' })

  return popup
}

function wireDistrictPopup(
  map: MapLibre,
  onClickRef: { current: ((d: DistrictSummary) => void) | undefined },
): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  map.on('click', 'ly-districts-fill', (e) => {
    const f = e.features?.[0]
    if (!f) return
    const props = f.properties ?? {}
    const nameTh = String(props.name_th ?? '—')
    const nameEn = String(props.name_en ?? '—')
    const riskLevel = String(props.risk_level ?? 'unknown') as RiskLevel | 'unknown'
    const count = props.complaint_count == null ? NaN : Number(props.complaint_count)
    const vulnScore = Number(props.vulnerability_score ?? 0)
    const vulnLevel = String(props.vulnerability_level ?? 'low') as RiskLevel
    const html = `
      <div class="popup-district">
        <div class="popup-district-name">${escape(nameEn)}</div>
        <div class="popup-district-local">${escape(nameTh)}</div>
        <div class="popup-row">
          <span class="popup-label">RISK LEVEL</span>
          <span class="popup-val" style="color: ${RISK_COLOR[riskLevel] ?? '#888'}">${riskLevel.toUpperCase()}</span>
        </div>
        <div class="popup-row">
          <span class="popup-label">RECENT REPORTS</span>
          <span class="popup-val">${Number.isFinite(count) ? count.toLocaleString() : 'no data'}</span>
        </div>
        <div class="popup-row">
          <span class="popup-label">VULNERABILITY</span>
          <span class="popup-val" style="color: ${riskLevel !== 'unknown' ? RISK_COLOR[vulnLevel] : '#888'}">${riskLevel !== 'unknown' ? `${vulnScore}/100` : 'no data'}</span>
        </div>
      </div>`
    popup.setLngLat(e.lngLat).setHTML(html).addTo(map)
    // Fire React callback so App.tsx can open the full DistrictPanel
    onClickRef.current?.({
      name_th: nameTh,
      name_en: nameEn,
      risk_level: riskLevel,
      complaint_count: count,
      civic_risk: civicToRisk(count),
      vulnerability_score: vulnScore,
      vulnerability_level: vulnLevel,
      population: getDistrictPop(nameEn) || getDistrictPop(nameTh),
    })
  })
  map.on('mouseenter', 'ly-districts-fill', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-districts-fill', () => { map.getCanvas().style.cursor = '' })
  return popup
}

function escape(s: string): string {
  return s.replace(/[&<"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c))
}

async function addOpenAQStations(map: MapLibre) {
  const data = await fetchOpenAQLatest()
  map.addSource('src-openaq', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-openaq-fill',
    type: 'circle',
    source: 'src-openaq',
    paint: {
      'circle-radius': 6,
      'circle-color': '#9c27b0',
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 1.5,
    },
  })
  map.addLayer({
    id: 'ly-openaq-label',
    type: 'symbol',
    source: 'src-openaq',
    layout: {
      'text-field': ['to-string', ['get', 'value']],
      'text-size': 10,
      'text-font': ['Fira GO Regular'],
      'text-offset': [0, 1.5],
    },
    paint: {
      'text-color': '#fff',
    },
  })
}

async function addOWMWeather(map: MapLibre) {
  const weather = await fetchOWMWeather()
  if (!weather) return
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [100.5018, 13.7563] },
      properties: {
        temp: weather.current.temp,
        desc: weather.current.weather[0]?.description ?? '',
      },
    }],
  }
  map.addSource('src-owm-weather', { type: 'geojson', data: fc, generateId: true })
  map.addLayer({
    id: 'ly-owm-weather',
    type: 'symbol',
    source: 'src-owm-weather',
    layout: {
      'text-field': ['concat', ['to-string', ['get', 'temp']], '°C\n', ['get', 'desc']],
      'text-size': 16,
      'text-font': ['Fira GO Regular'],
    },
    paint: {
      'text-color': '#fff',
      'text-halo-color': '#000',
      'text-halo-width': 2,
    },
  })
}

async function addGTFSTransit(map: MapLibre) {
  const data = await fetchMockGTFSRealtime()
  map.addSource('src-gtfs', { type: 'geojson', data, generateId: true })
  map.addLayer({
    id: 'ly-gtfs-dots',
    type: 'circle',
    source: 'src-gtfs',
    paint: {
      'circle-radius': 6,
      'circle-color': '#00e5ff',
      'circle-stroke-color': '#000',
      'circle-stroke-width': 2,
    },
  })
  map.addLayer({
    id: 'ly-gtfs-labels',
    type: 'symbol',
    source: 'src-gtfs',
    layout: {
      'text-field': ['concat', ['get', 'direction'], ' (', ['get', 'speed'], ' km/h)'],
      'text-size': 10,
      'text-font': ['Fira GO Regular'],
      'text-offset': [0, 1.5],
    },
    paint: {
      'text-color': '#00e5ff',
      'text-halo-color': '#000',
      'text-halo-width': 1,
    },
  })
}

async function addDynamicWorld(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('dynamic-world', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-dynamic-world',
    layerId:  'ly-dynamic-world',
    tiles:    ee.tiles,
    maxzoom:  15,
    opacity:  0.8,
  })
}

async function addSentinel1Sar(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('sentinel1-sar', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-sentinel1',
    layerId:  'ly-sentinel1',
    tiles:    ee.tiles,
    maxzoom:  14,
    opacity:  0.8,
  })
}

async function addLandsatThermal(map: MapLibre, activeDate?: string) {
  const ee = await fetchEETiles('landsat-thermal', activeDate, activeDate)
  if (!ee || !ee.tiles) return
  addRasterLayer(map, {
    sourceId: 'src-landsat-thermal',
    layerId:  'ly-landsat-thermal',
    tiles:    ee.tiles,
    maxzoom:  14,
    opacity:  0.7,
  })
}

// ── Additional Popup Wire Helpers ──────────────────────────────────────────

function wireAirbnbPopup(map: MapLibre): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })

  // Click on unclustered listings
  map.on('click', 'ly-airbnb-density', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const p = f.properties ?? {}
    const coords = (f.geometry.coordinates as [number, number]).slice() as [number, number]
    const price = typeof p.price === 'number' ? p.price.toLocaleString() : p.price ?? '—'
    const reviews = typeof p.numberOfReviews === 'number' ? p.numberOfReviews : p.numberOfReviews ?? '0'
    const name = p.name ?? 'Airbnb Listing'
    const roomType = p.roomType ?? 'Private Room'
    const neighbourhood = p.neighbourhood ?? 'Bangkok'
    const availability = typeof p.availability365 === 'number' ? `${p.availability365} days/yr` : '—'

    const html = `
      <div class="popup-airbnb">
        <div class="popup-airbnb-title">${escape(name)}</div>
        <div class="popup-airbnb-room-type">${escape(roomType)}</div>
        <div class="popup-row"><span class="popup-label">PRICE</span><span class="popup-val">฿${escape(String(price))}</span></div>
        <div class="popup-row"><span class="popup-label">NEIGHBOURHOOD</span><span class="popup-val">${escape(neighbourhood)}</span></div>
        <div class="popup-row"><span class="popup-label">REVIEWS</span><span class="popup-val">${escape(String(reviews))}</span></div>
        <div class="popup-row"><span class="popup-label">AVAILABILITY</span><span class="popup-val">${escape(availability)}</span></div>
      </div>`
    popup.setLngLat(coords).setHTML(html).addTo(map)
  })
  map.on('mouseenter', 'ly-airbnb-density', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-airbnb-density', () => { map.getCanvas().style.cursor = '' })

  // Click on clusters to zoom in
  map.on('click', 'ly-airbnb-clusters', (e) => {
    const features = map.queryRenderedFeatures(e.point, { layers: ['ly-airbnb-clusters'] })
    const f = features[0]
    if (!f || f.geometry.type !== 'Point') return
    const clusterId = f.properties.cluster_id
    const src = map.getSource('src-airbnb') as any
    if (src && typeof src.getClusterExpansionZoom === 'function') {
      src.getClusterExpansionZoom(clusterId, (err: any, zoom: number) => {
        if (!err && typeof zoom === 'number') {
          const coords = (f.geometry as any).coordinates as [number, number]
          map.easeTo({ center: coords, zoom: zoom + 0.5 })
        }
      })
    }
  })
  map.on('mouseenter', 'ly-airbnb-clusters', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-airbnb-clusters', () => { map.getCanvas().style.cursor = '' })

  return popup
}

function wireHistoricalEventsPopup(map: MapLibre): MapLibrePopup {
  const popup = new Popup({ closeButton: true, closeOnClick: true, className: 'city-popup' })
  map.on('click', 'ly-historical-events-core', (e) => {
    const f = e.features?.[0]
    if (!f || f.geometry.type !== 'Point') return
    const props = f.properties ?? {}
    const coords = (f.geometry.coordinates as [number, number]).slice() as [number, number]
    const typeLabel: Record<string, string> = {
      'wwii-bombing': 'WWII BOMBING',
      'industrial-fire': 'INDUSTRIAL FIRE',
      'chemical-spill': 'CHEMICAL SPILL',
      'flood-major': 'MAJOR FLOOD',
      'civil-unrest': 'CIVIL UNREST',
    }
    const html = `
      <div class="popup-historical">
        <div class="popup-historical-type">${escape(typeLabel[String(props.type)] ?? props.type)}</div>
        <div class="popup-historical-name">${escape(props.name)}</div>
        ${props.nameLocal ? `<div class="popup-historical-name-th">${escape(props.nameLocal)}</div>` : ''}
        <div class="popup-historical-date">${escape(props.date)}</div>
        <div class="popup-historical-impact">${escape(props.impactDescription)}</div>
        <div class="popup-historical-source">SOURCE · ${escape(props.source)}</div>
      </div>`
    popup.setLngLat(coords).setHTML(html).addTo(map)
  })
  map.on('mouseenter', 'ly-historical-events-core', () => { map.getCanvas().style.cursor = 'pointer' })
  map.on('mouseleave', 'ly-historical-events-core', () => { map.getCanvas().style.cursor = '' })
  return popup
}

