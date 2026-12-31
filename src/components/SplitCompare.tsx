/**
 * SplitCompare — up to 8 independent satellite panes.
 *
 * Each pane has its own city + lens + date — so you can compare:
 *   - city vs city         (BKK NDVI | SIN NDVI | CNX true-color)
 *   - then vs now          (BKK aerosol today | BKK aerosol −30d)
 *   - lens vs lens         (BKK true-color | BKK surface-heat | BKK CO)
 *   - any combination of the above, up to 8-ways
 *
 * Grid layouts (presets 2 / 4 / 6 / 8):
 *   2 panes → side by side (or stacked on mobile)
 *   3 panes → 3 columns
 *   4 panes → 2 × 2 grid
 *   6 panes → 3 × 2 grid
 *   8 panes → 4 × 2 grid
 */
import { useEffect, useRef, useState, useCallback, useMemo, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { embedCode, embedUrl } from '../lib/embed'
import { EMBED, LANG, PLAIN, say, t, type EmbedLang } from '../lib/embed-words'
import { Map as MapLibreMap, ScaleControl } from 'maplibre-gl'
import { CLUSTERS, isCluster } from '../config/clusters'
import { CITIES, groupCitiesByRegion, type CityConfig, type BasemapId } from '../config/cities'
import { useCityStore } from '../store/cityStore'
import { useUIStore } from '../store/uiStore'
import { fetchAQI, type CityAQI } from '../data/openmeteo-aq'
import { fetchWeather, type CityWeather } from '../data/openmeteo'
import { cacheTimestamp } from '../lib/cached-fetch'
import { CityTwinWorkbench } from './CityTwinWorkbench'
import { CityFormPanel } from './CityFormPanel'
import { CompareDiagrams, type PaneReadoutData } from './CompareDiagrams'
import { CITY_ELEMENTS, fetchCityImage, type CityElement, type CityImage } from '../data/city-image'
import { freshnessLabel } from '../lib/freshness'
import { BUILDINGS_FROM_ZOOM, coverageLine, keepCity3D, wireBuildingPopup } from '../lib/city-3d'
import { FORM_WINDOW_M, fetchFormBuildings, fetchFormGreen, sideKey, sideOf, squareAround, type FormBuildings, type FormGreen } from '../data/city-form'
import { fetchCityStops, MAX_MINUTES, WALK_M_PER_MIN, type CityStops, type CityWalk } from '../data/city-walk'
import { fetchCityNeeds, NEED_LABEL, reachedWithin, type CityNeeds } from '../data/city-needs'
import { copy } from '../lib/compare-copy'
import { cookedGeoJSON, downloadBlob, readCityCooked } from '../lib/cooked-export'
import { buildPlaceDxfAsync, cadZipName, packCadZip, type VerticalMode } from '../lib/cad-export'
import { fetchPlaceTerrain, type PlaceTerrain } from '../lib/terrain-load'
import { keepContours } from '../lib/contour-layers'
import { TERRAIN_LABEL } from '../lib/terrain-contours'
import { HEIGHT_BANDS, heightBandCounts } from '../lib/height-bands'
import { methodNote, NOTE_LANGS, type NoteLang } from '../lib/method-notes'
import { panePng, type PngLegendItem } from '../lib/pane-png'
import { fetchFleet, FLEETS, follow, pace, type Track } from '../data/live-fleet'
import { CitySearch } from './CitySearch'
import { isSite, rootId, siteCity } from '../lib/typed-cities'
import { cityAt, ordinal, placeText, rankOf } from '../lib/population'
import { PaneSky } from './PaneSky'
import { SKIES, SKY_MPP, type Sky } from '../data/sky'
import { fetchCityShade, LOW_HOUSE_M, SHADE_HOURS, type CityShade } from '../data/city-shade'
import { atLocalHour, compass, sunAt, type Sun } from '../lib/sun'
import { startWeather, WEATHER_NAME, WEATHERS, weatherNow, type Weather, type WeatherChoice } from '../lib/weather-fx'
import { FLOW_INK, keepForm, updateFlow, updateMove, updateShade, walkInk, type Around, type Flow, type FormLens, type FormNow, type Ground, type Structure } from '../lib/form-layers'
import { clearImage, drawWholeImage, LYNCH_INK } from '../lib/lynch-layers'
import { keepNamesSingle } from '../lib/place-names'
import { arrange } from '../lib/layer-order'
import { fetchWholeImage, type WholeImage } from '../data/whole-image'
import { startTraces } from '../lib/flow-traces'
import { fetchCitySyntax, fetchCityWalk, type CitySyntax } from '../data/city-syntax'
import { CLOSEST_MPP, finestScale, fromGround, metresPerPixel, toGround, WIDEST_MPP, zoomForScale, type CameraView, type GroundView } from '../lib/linked-camera'
import { pearson } from '../lib/stats'
import { populationDensityPerKm2 } from '../lib/city-facts'
import {
  getBasemapDef, BASEMAP_GROUPS, isTemporalBasemap, hasMapboxToken,
} from './MapView'

const DATES = { en: 'en-GB', th: 'th-TH-u-ca-gregory', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', vi: 'vi-VN' }[LANG]
const MS_DAY    = 86_400_000
const MAX_BACK  = 30
/** Marks a camera move as made by the app, so linked panes do not chase it. */
const OURS = { ours: true }
/** NASA lenses have 250 m pixels or coarser; closer in than this they are one flat colour. */
const COARSE_LENS_MPP = 60
/** Side of the study window in data/city-image.ts (studyBounds). */
const STUDY_WINDOW_M = 4000
/** Metres per pixel that fit a study window in this map with a margin. */
const studyScale = (map: MapLibreMap, side: number, tilted: boolean) => {
  const box = map.getContainer()
  const { clientWidth, clientHeight } = box
  // One map in someone else's page: fill what the numbers and the note leave.
  // Tilted, it turns, so there is room for the square's diagonal.
  const pane = box.closest('.embed') && box.parentElement
  if (pane) {
    const measured = side !== STUDY_WINDOW_M
    const top = measured ? pane.querySelector<HTMLElement>('.split-pane-stats')?.offsetHeight ?? 0 : 0
    const bottom = measured ? (clientWidth < 600 ? 60 : 32) : 0
    map.setPadding({ top, bottom, left: 0, right: 0 })
    if (measured) return Math.max((side * (tilted ? 1.45 : 1.06)) / Math.max(1, clientWidth), (side * (tilted ? 1.15 : 1.06)) / Math.max(1, clientHeight - top - bottom))
  }
  // The measured square is the figure itself: clear of the numbers above it and
  // the line below it, or eight small maps show it with its edges covered.
  const covered = side === STUDY_WINDOW_M ? 56 : 2 * 84
  // Turned and tilted, the square is about a third wider on screen.
  return side / Math.max(1, Math.min((clientWidth - 56) / (tilted ? 1.35 : 1), clientHeight - covered))
}
/** Fold them only until the reader opens them: then they stay as left. */
const foldCredits = (map: MapLibreMap) => {
  if (map.getContainer().dataset.creditsAsked) return
  const credits = map.getContainer().querySelector('.maplibregl-ctrl-attrib')
  credits?.classList.remove('maplibregl-compact-show')
  credits?.removeAttribute('open')
}
// MAX_PANES = 8 (enforced via panel-count button presets: 2 / 4 / 6 / 8)
const MIN_PANES = 2

// ── Live traffic overlay (global) ─────────────────────────────────────────────
// Mapbox Traffic v1 is a worldwide vector tileset — it drops onto any MapLibre
// map for ANY city using the existing Mapbox token. No Google billing, no rebuild.
const MAPBOX_TOKEN  = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string) ?? ''
const TRAFFIC_SRC   = 'mb-traffic'
const TRAFFIC_LAYER = 'mb-traffic-line'
const TRAFFIC_TILES = `https://api.mapbox.com/v4/mapbox.mapbox-traffic-v1/{z}/{x}/{y}.vector.pbf?access_token=${MAPBOX_TOKEN}`

/** Add or remove the live-traffic overlay on a pane's map. Works for every city. */
function applyTraffic(map: MapLibreMap, on: boolean) {
  if (!map.isStyleLoaded()) return  // caller retries on 'idle' / 'styledata'
  const hasSrc = !!map.getSource(TRAFFIC_SRC)
  if (on && !hasSrc) {
    map.addSource(TRAFFIC_SRC, { type: 'vector', tiles: [TRAFFIC_TILES], maxzoom: 16 })
    map.addLayer({
      id: TRAFFIC_LAYER,
      type: 'line',
      source: TRAFFIC_SRC,
      'source-layer': 'traffic',
      paint: {
        // standard congestion ramp (green → amber → orange → red) — semantic, not decorative
        'line-color': [
          'match', ['get', 'congestion'],
          'low',      '#22c55e',
          'moderate', '#f59e0b',
          'heavy',    '#fb8c00',
          'severe',   '#e53935',
          '#22c55e',
        ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 12, 2.6, 16, 5],
        'line-opacity': 0.85,
      },
    })
  } else if (!on && hasSrc) {
    if (map.getLayer(TRAFFIC_LAYER)) map.removeLayer(TRAFFIC_LAYER)
    map.removeSource(TRAFFIC_SRC)
  }
}

/** Panes keep an id of their own, so closing one leaves the others' maps alone. */
let lastPaneId = 0

interface PaneState {
  id:      number
  cityId:  string
  basemap: BasemapId
  date:    string
}

interface CompareSnapshot {
  aqi: CityAQI | null
  weather: CityWeather | null
  aqiFetchedAt: number | null
  weatherFetchedAt: number | null
}

type CompareMetricId =
  | 'green'
  | 'green-cover'
  | 'gdp-pc'
  | 'economic-density'
  | 'population-density'
  | 'walkability'
  | 'gini'
  | 'congestion'
  | 'aqi'
  | 'pm25'
  | 'temperature'

interface CompareMetric {
  id: CompareMetricId
  label: string
  shortLabel: string
  unit: string
  source: string
  value: (city: CityConfig, live: CompareSnapshot | null) => number | null
  format: (value: number) => string
}

const COMPARE_METRICS: CompareMetric[] = [
  {
    id: 'green', label: 'Green space / person', shortLabel: 'GREEN', unit: 'm²/person',
    source: 'Curated estimate, no source on file',
    value: (c) => c.demographics?.greenSpaceM2PerPerson ?? null,
    format: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}K m²` : `${v.toFixed(v < 10 ? 1 : 0)} m²`,
  },
  {
    id: 'green-cover', label: 'Green coverage', shortLabel: 'GREEN %', unit: '% city area',
    source: 'Curated city dataset',
    value: (c) => c.demographics?.greenSpacePct ?? null,
    format: (v) => `${v.toFixed(1)}%`,
  },
  {
    id: 'gdp-pc', label: 'GDP per capita', shortLabel: 'GDP/PC', unit: 'USD/year',
    source: 'Curated city economic profile; output proxy, not household income',
    value: (c) => c.demographics?.gdpPerCapitaUsd ?? null,
    format: (v) => `$${(v / 1000).toFixed(v < 10_000 ? 1 : 0)}K`,
  },
  {
    id: 'economic-density', label: 'Economic density', shortLabel: 'GDP/KM²', unit: '$M/km²',
    source: 'City GDP divided by administrative area',
    value: (c) => c.demographics?.gdpBillionUsd != null && c.area_km2 > 0
      ? (c.demographics.gdpBillionUsd * 1000) / c.area_km2
      : null,
    format: (v) => `$${v.toFixed(0)}M`,
  },
  {
    id: 'population-density', label: 'Population density', shortLabel: 'DENSITY', unit: 'people/km²',
    source: 'Population divided by administrative area',
    value: (c) => c.demographics ? populationDensityPerKm2(c) : null,
    format: (v) => `${Math.round(v).toLocaleString()}`,
  },
  {
    id: 'walkability', label: 'Walkability', shortLabel: 'WALK', unit: '0-100',
    source: 'Curated city profile',
    value: (c) => c.demographics?.walkabilityScore ?? null,
    format: (v) => `${v.toFixed(0)}/100`,
  },
  {
    id: 'gini', label: 'Income inequality', shortLabel: 'GINI', unit: '0-1',
    source: 'Curated city profile; lower is more equal',
    value: (c) => c.demographics?.giniCoefficient ?? null,
    format: (v) => v.toFixed(2),
  },
  {
    id: 'congestion', label: 'Traffic congestion', shortLabel: 'TRAFFIC', unit: '% extra time',
    source: 'Curated TomTom-style city profile',
    value: (c) => c.demographics?.trafficCongestionPct ?? null,
    format: (v) => `${v.toFixed(0)}%`,
  },
  {
    id: 'aqi', label: 'Current US AQI', shortLabel: 'AQI', unit: 'index',
    source: 'Open-Meteo Air Quality feed',
    value: (_, live) => live?.aqi?.usAqi ?? null,
    format: (v) => `${v.toFixed(0)}`,
  },
  {
    id: 'pm25', label: 'Current PM2.5', shortLabel: 'PM2.5', unit: 'µg/m³',
    source: 'Open-Meteo Air Quality feed',
    value: (_, live) => live?.aqi?.pm25 ?? null,
    format: (v) => `${v.toFixed(1)}`,
  },
  {
    id: 'temperature', label: 'Current temperature', shortLabel: 'TEMP', unit: '°C',
    source: 'Open-Meteo Weather feed',
    value: (_, live) => live?.weather?.temp ?? null,
    format: (v) => `${v.toFixed(0)}°`,
  },
]

const METRIC_BY_ID = Object.fromEntries(COMPARE_METRICS.map((metric) => [metric.id, metric])) as Record<CompareMetricId, CompareMetric>
const PANE_METRICS: CompareMetricId[] = ['green', 'gdp-pc', 'aqi', 'temperature']

function todayStr(): string {
  return new Date().toISOString().split('T')[0]
}
function daysAgo(date: string): number {
  const d = Math.floor((Date.now() - new Date(date).getTime()) / MS_DAY)
  return Math.max(0, Math.min(MAX_BACK, d))
}
function dateFromDaysAgo(n: number): string {
  return new Date(Date.now() - n * MS_DAY).toISOString().split('T')[0]
}
function prettyDate(date: string): string {
  return new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function relationshipLabel(r: number): string {
  const strength = Math.abs(r) >= 0.7 ? 'strong' : Math.abs(r) >= 0.4 ? 'moderate' : Math.abs(r) >= 0.2 ? 'weak' : 'little'
  if (Math.abs(r) < 0.2) return `${strength} linear relationship`
  return `${strength} ${r > 0 ? 'positive' : 'negative'} relationship`
}

function PaneMetricDock({ city, name, live, loading }: { city: CityConfig; name: React.ReactNode; live: CompareSnapshot | null; loading: boolean }) {
  // The envelope says how far to trust the number above it, so it must be legible
// at every width. Measured at 1024 and 390: "REFERENCE · MIXED YEARS" and
// "OPEN-METEO · FEED · NOW" were both ellipsis-clipped to "REFERENCE · MIXED
// YEA…", which hides the exact caveat the line exists to carry. The fix is a
// shorter form, not a wider box — widening would cost the map space the same
// way the reading column did.
const feedEnvelope = (fetchedAt: number | null | undefined, ttlMs: number): string => {
    if (!fetchedAt) return 'NO DATA'
    const tier = Date.now() - fetchedAt <= ttlMs ? 'FEED' : 'CACHE'
    // The source is already named by the metric's own title attribute; the tier
    // and the age are what cannot be inferred from the number.
    return `${tier} · ${freshnessLabel(fetchedAt)}`
  }
  const envelopeFor = (id: CompareMetricId): string => {
    if (id === 'aqi' || id === 'pm25') {
      return feedEnvelope(live?.aqiFetchedAt, 10 * 60_000)
    }
    if (id === 'temperature') {
      return feedEnvelope(live?.weatherFetchedAt, 10 * 60_000)
    }
    return 'NO SOURCE'
  }

  return (
    <div className="split-pane-stats" aria-label={`${city.name} comparison metrics`}>
      <strong className="split-pane-city">{name}</strong>
      {PANE_METRICS.map((id) => {
        const metric = METRIC_BY_ID[id]
        const value = metric.value(city, live)
        return (
          <div key={id} className="split-pane-stat" title={`${metric.label} · ${metric.source}`}>
            <span className="split-pane-stat-label">{metric.shortLabel}</span>
            <span className="split-pane-stat-value">
              {value != null ? metric.format(value) : loading && (id === 'aqi' || id === 'temperature') ? '…' : '—'}
            </span>
            <span className="split-pane-stat-envelope">{envelopeFor(id)}</span>
          </div>
        )
      })}
    </div>
  )
}

/** Undefined while it loads, null when the source had no answer. */
/** The one entry in a map's city menu that is not a city. */
const TYPE = '__type'

interface CityForm { buildings?: FormBuildings | null; green?: FormGreen | null; walk?: CityWalk | null; stops?: CityStops | null; shade?: CityShade | null; syntax?: CitySyntax | null; needs?: CityNeeds | null | false }

function useCityForm(city: CityConfig, ground: Ground | null, over: Structure | null, solids: boolean): CityForm & { retry: () => void } {
  const [form, setForm] = useState<{ key: string } & CityForm>({ key: '' })
  const [attempt, setAttempt] = useState(0)
  const key = city.center.join() + sideKey(city)
  useEffect(() => {
    let live = true
    const keep = (part: CityForm) => { if (live) setForm((f) => ({ ...(f.key === key ? f : { key }), ...part })) }
    // What failed before is being asked for again: say so, not that it failed.
    setForm((f) => ({ ...f, buildings: f.buildings ?? undefined, green: f.green ?? undefined, walk: f.walk ?? undefined, stops: f.stops ?? undefined, shade: f.shade ?? undefined, syntax: f.syntax ?? undefined, needs: f.needs ?? undefined }))
    // The streets a walk is made of are quick: they get the line to themselves
    // first. Space syntax reads far more, so its ground does not wait for it.
    const streets = over === 'move' ? fetchCityWalk(city).then((walk) => keep({ walk }), () => keep({ walk: null })) : Promise.resolve()
    if (over === 'syntax') fetchCitySyntax(city).then((syntax) => keep({ syntax }), () => keep({ syntax: null }))
    if (over === 'move') fetchCityStops(city).then((stops) => keep({ stops }), () => keep({ stops: null }))
    if (over === 'move') streets.then(() => fetchCityWalk(city).catch(() => null)).then((walk) => fetchCityNeeds(city, walk)).then((needs) => keep({ needs }), () => keep({ needs: null }))
    if (ground === 'shade') streets.then(() => fetchCityShade(city)).then((shade) => keep({ shade }), () => keep({ shade: null }))
    else if (ground || solids) streets.then(() => fetchFormBuildings(city)).then((buildings) => keep({ buildings }), () => keep({ buildings: null }))
    if (ground === 'figure' || ground === 'green') fetchFormGreen(city).then((green) => keep({ green }), () => keep({ green: null }))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // The layers as such, not only whether there are any: what failed is asked for
    // again on the next press, and what arrived comes back from memory.
  }, [key, ground, over, solids, attempt])
  return { ...(form.key === key ? form : {}), retry: () => { setForm({ key: '' }); setAttempt(attempt + 1) } }
}

/** Live positions while someone is looking: `failed` when the city has a feed and
 *  it does not answer. */
interface Live { tracks: Map<string, Track>; failed: boolean }
const NO_TRACKS: Live = { tracks: new Map(), failed: false }
function useFleet(cityId: string, on: boolean): Live | null {
  const [live, setLive] = useState<{ id: string } & Live>({ id: '', ...NO_TRACKS })
  const has = on && cityId in FLEETS
  useEffect(() => {
    if (!has) return
    let open = true
    const ask = () => {
      if (document.hidden) return
      fetchFleet(cityId).then(
        ({ movers }) => { if (open) setLive((l) => ({ id: cityId, failed: false, tracks: follow(l.id === cityId ? l.tracks : new Map(), movers) })) },
        // Old positions are not where anything is now.
        () => { if (open) setLive({ id: cityId, tracks: new Map(), failed: true }) },
      )
    }
    ask()
    const timer = setInterval(ask, 15_000)
    // Back from another tab: what is on screen is old, so ask at once.
    document.addEventListener('visibilitychange', ask)
    return () => { open = false; clearInterval(timer); document.removeEventListener('visibilitychange', ask) }
  }, [cityId, has])
  return !has ? null : live.id === cityId ? live : NO_TRACKS
}

/** Vehicles inside the measured square. */
const inSquare = (city: CityConfig, tracks: Map<string, Track>) => {
  const { west, south, east, north } = squareAround(city.center, FORM_WINDOW_M)
  return [...tracks.values()].filter((t) => { const { lng, lat } = t[t.length - 1]; return lng >= west && lng <= east && lat >= south && lat <= north })
}

/** The fourth figure of the movement view: what the city publishes, or that it does not. */
function liveRow(city: CityConfig, live: Live | null): [string, string, string] {
  if (!live) return [t('Live'), '—', t('no open feed')]
  const { kind } = FLEETS[rootId(city.id)]
  const label = t({ transit: 'Transit', bikes: 'Bikes', taxis: 'Free taxis' }[kind])
  if (live.failed) return [label, '—', t('feed not working')]
  if (!live.tracks.size) return [label, '…', t('now')]
  const here = inSquare(city, live.tracks)
  // No dock in this square is not the same as no bike left in one.
  if (kind === 'bikes') return here.length ? [label, here.reduce((sum, t) => sum + (t[t.length - 1].bikes ?? 0), 0).toLocaleString('en'), t('docked now')] : [label, '—', t('no docks here')]
  const speed = kind === 'transit' ? pace(here) : null
  return [label, here.length.toLocaleString('en'), speed === null ? t('reported now') : `${Math.round(speed)} km/h ${t('now')}`]
}

const pct = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)}%`

/** Which ground the figures are about. */
function squareText(city: CityConfig): string {
  const size = city.side ? t(`${city.side} × ${city.side} m`) : t('2 × 2 km')
  if (city.place) return `${size.replace(/ /g, '\u00a0')} · ${city.place}` // the size is never broken over two lines
  return city.side && !isSite(city) ? size : `${t(isSite(city) ? 'chosen' : 'central')} ${size}`
}

/** What the drawing measures, above the drawing. */
function FormDock({ city, name, lens, form: { buildings: b, green: g, walk: w, stops: s, shade: d, syntax: x }, minutes, hour, sun, live, sunlit }: { name: React.ReactNode; sunlit: boolean; city: CityConfig; lens: FormLens; form: CityForm; minutes: number; hour: number; sun: Sun; live: Live | null }) {
  const say = <T,>(from: T | null | undefined, value: (from: T) => string) => (from === undefined ? '…' : from === null ? '—' : value(from))
  const near = b && g ? b.centres.filter(([lng, lat]) => g.near(lng, lat)).length / b.centres.length : b === null || g === null ? null : undefined
  /** Where this reading sits among the cities of the registry, measured the same way. */
  const place = (measure: string, v: number | null | undefined, range?: [number, number] | null) => {
    if (w?.what) return undefined // an idea has no place among real cities
    if (sideOf(city) !== FORM_WINDOW_M) return undefined // nor has a few streets among city centres
    const r = rankOf(measure, v, cityAt(city.center)?.id ?? city.id, range)
    if (!r) return undefined
    const o = placeText(r, LANG === 'en' ? ordinal : String)
    return { short: EMBED ? t('{o} of {of}', { o, of: r.of }) : `${placeText(r)}/${r.of}`, long: LANG === 'en' ? `${r.to ? `between ${ordinal(r.rank)} and ${ordinal(r.to)}` : o} highest of ${r.of} cities` : `${placeText(r)}/${r.of}`, of: r.of }
  }
  const rows: Array<[string, string, string, { short: string; long: string; of: number }?, string?]> = lens === 'figure' ? [
    ['Built on', say(b, (v) => pct(v.builtPct)), 'of area', b ? place('built', b.builtPct) : undefined],
    ['Buildings', say(b, (v) => Math.round(v.perKm2).toLocaleString('en')), 'per km²', b ? place('buildings', b.perKm2) : undefined],
    ['Typical', say(b, (v) => (v.medianM2 === null ? '—' : `${Math.round(v.medianM2)}`)), 'm² footprint', b ? place('footprint', b.medianM2) : undefined],
    ['Green', say(g, (v) => pct(v.greenPct)), 'of area', g ? place('green', g.greenPct) : undefined],
  ] : lens === 'move' ? [
    // The population's reach is read at ten minutes; another minute is another question.
    [t(EMBED ? '{n}-min walk covers' : 'In {n} min', { n: minutes }), say(w, (v) => pct(v.reach[minutes])), 'ring', minutes === 10 && w ? place('reach', w.reach[10], [w.reachLow[10], w.reachHigh[10]]) : undefined, w ? `${Math.round(w.reachLow[minutes])}–${pct(w.reachHigh[minutes])}` : undefined],
    ['Detour', say(w, (v) => (v.detour === null ? '—' : `${EMBED ? '' : '×'}${v.detour.toFixed(2)}`)), 'vs line', w ? place('detour', w.detour, w.detourRange) : undefined, w?.detourRange?.map((v) => v.toFixed(2)).join('–')],
    ['Stops', say(s, (v) => v.count.toLocaleString('en')), 'mapped'],
    liveRow(city, live),
  ] : lens === 'syntax' ? [
    ['Busiest 10%', say(x, (v) => pct(v.top10)), 'of walking', x ? place('top10', x.top10) : undefined],
    ['Turning', say(x, (v) => v.turns.toFixed(1)), 'right angles', x ? place('turns', x.turns) : undefined],
    ['In reach', say(x, (v) => Math.round(v.near).toLocaleString('en')), 'street pieces'],
    ['Measured', say(x, (v) => v.count.toLocaleString('en')), 'street pieces'],
  ] : lens === 'shade' ? [
    ['In shade', sun.altitude <= 0 ? t('Night') : say(d, (v) => { const at = v.day.find((x) => x.hour === hour)?.pct; return at == null ? '—' : `${v.coverage.satellite + (v.coverage.estimated ?? 0) + v.coverage.unknown ? '~' : ''}${pct(at)}` }), sun.altitude <= 0 ? 'sun is down' : d && d.known < 0.5 ? 'few heights' : 'open ground'],
    ['Sun height', sun.altitude <= 0 ? '—' : `${Math.round(sun.altitude)}°`, 'above horizon'],
    ['Sun from', sun.altitude <= 0 ? '—' : t(compass(sun.azimuth)), 'compass'],
    ['Heights', say(d, (v) => pct(v.known * 100)), 'known'],
  ] : [
    ['Green', say(g, (v) => pct(v.greenPct)), 'of area', g ? place('green', g.greenPct) : undefined],
    ['Trees', say(g, (v) => pct(v.treePct)), 'of area', g ? place('trees', g.treePct) : undefined],
    ['Near green', say(near, (v) => pct(v * 100)), 'buildings'],
    ['Water', say(g, (v) => pct(v.waterPct)), 'of area'],
  ]
  // The badge after a value is a place in the population, so the band says what it is out of.
  const ranked = rows.map(([, , , r]) => r?.of).find((of): of is number => typeof of === 'number')
  return (
    <div className="split-pane-stats" aria-label={`${city.name} measured form`}>
      <strong className="split-pane-city">{name}<small>{sunlit ? `${atLocalHour(city.timezone, hour).toLocaleDateString(DATES, { timeZone: city.timezone, day: 'numeric', month: 'short' })}, ${hour}:00 ${t('there')}` : squareText(city)}{lens === 'move' && !sunlit && city.timezone && `, ${new Date().toLocaleTimeString('en-GB', { timeZone: city.timezone, hour: '2-digit', minute: '2-digit' })} ${t('there')}`}{ranked && <span className="split-pane-stat-legend"> · {t('rank among {n} cities', { n: ranked })}</span>}</small></strong>
      {rows.map(([label, value, unit, rank, range]) => (
        <div key={label} className="split-pane-stat">
          <span className="split-pane-stat-label">{t(EMBED ? PLAIN[label] ?? label : label)}</span>
          {/* The place sits beside the value, never inside it: the value is the reading alone. */}
          <span className="split-pane-stat-reading"><span className="split-pane-stat-value">{value}</span>{rank && <i className="split-pane-stat-place" title={rank.long}><span aria-hidden>{rank.short}</span><span className="measure-full">{rank.long}</span></i>}</span>
          <span className="split-pane-stat-envelope" title={range && t('Half of the starting points near the centre fall in this range')}>{range && `${range} `}{range && unit === 'vs line' && !EMBED ? '' : w?.what && (unit === 'ring' || unit === 'vs line') ? <b className="idea">{t('with the drawn path')}</b> : t(EMBED ? PLAIN[unit] ?? unit : unit)}</span>
        </div>
      ))}
    </div>
  )
}

const shadeLeftOut = (city: CityConfig) => (city.side ? 'Trees and hills are left out; buildings up to 250 m outside the square cast their shadows in.' : 'Trees, hills and buildings outside the square are left out.')

/** Where the 3D heights over the photo come from, in Thai or Chinese. */
const otherHeights = (c: NonNullable<CityForm['buildings']>['coverage'], city: CityConfig) => t('Building heights: {a} recorded, {b} estimated, {c} unknown and drawn flat. This {s}. Overture Maps, {d}.', {
  s: t(city.side ? `${city.side} × ${city.side} m` : '2 × 2 km'),
  a: (c.height + c.floors).toLocaleString('en'), b: (c.satellite + (c.estimated ?? 0)).toLocaleString('en'), c: c.unknown.toLocaleString('en'),
  d: new Date(c.osmDate).toLocaleDateString(DATES, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
})

/** The same line in Thai or Chinese: every caveat the English one carries. */
function needsLine(needs: CityNeeds | null | false | undefined, walk: CityWalk | null | undefined, lang: EmbedLang, brief = false): string {
  if (needs === false) return ''
  if (needs === undefined) return copy(lang, 'Reading daily needs…')
  if (needs === null) return copy(lang, 'Daily needs could not be read.')
  const five = reachedWithin(needs.readings, 5), ten = reachedWithin(needs.readings, 10)
  const list = needs.readings.filter((r) => !brief || r.mapped === 0 || (walk != null && r.minutes === null)).map((r) => {
    const name = copy(lang, NEED_LABEL[r.id])
    if (r.mapped === 0) return `${name} ${copy(lang, 'none mapped')}`
    if (walk == null || r.minutes === null) return walk == null ? `${name} —` : `${name} ${copy(lang, 'not reached in 12 min')}`
    return `${name} ${r.minutes < 10 ? r.minutes.toFixed(1) : Math.round(r.minutes)} ${copy(lang, 'min')}`
  }).join(' · ')
  return `${copy(lang, 'Daily needs')} ${copy(lang, '5 min')} ${copy(lang, '{n} of {k}', five)} · ${copy(lang, '10 min')} ${copy(lang, '{n} of {k}', ten)}. ${list}`
}

function heightLine(b: FormBuildings, lang: EmbedLang): string {
  const counts = heightBandCounts(b.footprints.features)
  return HEIGHT_BANDS.map((band) => `${copy(lang, band.label)} ${counts[band.id].toLocaleString('en')}`).join(' · ')
}

function otherLine(lens: FormLens, { buildings: b, green: g, walk: w, shade: d, syntax: x, needs }: CityForm, tilted: boolean, city: CityConfig, live: Live | null, flow: Flow, lang: EmbedLang = LANG, brief = false): string {
  const from = lens === 'shade' ? d : lens === 'move' ? w : lens === 'syntax' ? x : lens === 'green' ? g : b
  const tx = (english: string, fill?: Record<string, string | number>) => say(lang, english, fill)
  if (!from) return tx(from === undefined ? 'Reading map data…' : 'No data came back.')
  const n = (v: number) => v.toLocaleString('en')
  if (lens === 'shade' && d) {
    const c = d.coverage, guessed = c.satellite + (c.estimated ?? 0)
    return [d.known < 0.5 ? tx('Too few heights here to give a shade figure.') : '',
      tx(guessed ? '{a} of {b} buildings have a height, {c} of them estimated.' : '{a} of {b} buildings have a height.', { a: n(c.total - c.unknown), b: n(c.total), c: n(guessed) }),
      c.unknown ? tx('The other {a}, grey, are assumed to be low houses of {n} m.', { a: n(c.unknown), n: LOW_HOUSE_M }) : '',
      tx(shadeLeftOut(city))].filter(Boolean).join(' ')
  }
  const heights = tilted && b ? ` ${tx(b.coverage.estimated ? 'Heights for {a} of {b} buildings ({c} estimated), the rest flat.' : 'Heights for {a} of {b} buildings, the rest flat.', { a: n(b.count - b.coverage.unknown), b: n(b.count), c: n(b.coverage.estimated ?? 0) })}` : ''
  if (lens === 'syntax') return tx(flow === 'to' ? 'A model, not a count. Colour: how little turning leads to a street from about 800 m around. Dots still walk through.' : 'A model, not a count: dots walk the ways with the least turning, about 800 m.')
  if (lens === 'move') {
    const moving = live && !live.failed ? ` ${tx({ transit: 'White or black dots: buses, trams.', bikes: 'White or black dots: bikes to hire.', taxis: 'White or black dots: free taxis.' }[FLEETS[rootId(city.id)].kind])}` : ''
    return `${tx('Amber: reached on foot. Grey: not reached in time. Ring: with nothing in the way. Small circles: stops.')}${w ? drawnWalk(w, lang) : ''}${moving} ${needsLine(needs, w, lang, brief)}${heights}`
  }
  if (lens === 'green') return tx(b === null ? 'Dark: trees. Light: grass, shrubs. ESA 2021. No building outlines.' : 'Dark: trees. Light: grass, shrubs. Near: 300 m from 0.5 ha of green. ESA 2021, Overture Maps.') + heights
  return [b && b.tracedPct >= 1 ? tx('{p}% traced by machine.', { p: Math.round(b.tracedPct) }) : '',
    `OpenStreetMap, Overture Maps, ${b ? new Date(b.coverage.osmDate).toLocaleDateString(DATES, { month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''}.`,
    b ? heightLine(b, lang) : '',
    g === null ? tx('No land cover data.') : ''].filter(Boolean).join(' ') + heights
}

/** The figure is the typical start's; said only where the one walk on the map is not typical. */
const drawnWalk = (w: CityWalk, lang: EmbedLang) => (w.drawn[10] < w.reachLow[10] || w.drawn[10] > w.reachHigh[10] ? ` ${say(lang, 'The walk drawn, from the exact centre, reaches {p}% in 10 min.', { p: Math.round(w.drawn[10]) })}` : '')

/** One line on the map: where the drawing comes from and what it leaves out. */
function formLine(lens: FormLens, form: CityForm, tilted: boolean, city: CityConfig, live: Live | null, paper: boolean, flow: Flow, lang: EmbedLang = LANG, brief = false): string {
  const { buildings: b, green: g, walk: w, shade: d, syntax: x, needs } = form
  if (lang !== 'en') return otherLine(lens, form, tilted, city, live, flow, lang, brief)
  if (lens === 'shade') {
    if (!d) return d === undefined ? 'Reading building heights…' : 'No building heights came back. Nothing is drawn.'
    const c = d.coverage, n = (v: number) => v.toLocaleString('en'), guessed = c.satellite + (c.estimated ?? 0)
    return `${d.known < 0.5 ? 'Too few heights here to give a shade figure. ' : ''}${n(c.total - c.unknown)} of ${n(c.total)} buildings have a height${guessed ? `, ${n(guessed)} of them estimated` : ''}.${c.unknown ? ` The other ${n(c.unknown)}, grey, are assumed to be low houses of ${LOW_HOUSE_M} m.` : ''} ${shadeLeftOut(city)}`
  }
  const heights = tilted && b ? ` Heights for ${(b.count - b.coverage.unknown).toLocaleString('en')} of ${b.count.toLocaleString('en')} buildings${b.coverage.estimated ? `, ${b.coverage.estimated.toLocaleString('en')} of them estimated` : ''}, the rest flat.` : ''
  if (lens === 'syntax') return x === undefined ? 'Reading and measuring the streets. This can take half a minute.' : x === null ? 'No street network came back.'
    : flow === 'to' ? 'A model, not a count. Colour: how little turning leads to a street from about 800 m around. Dots still walk through.'
      : 'A model, not a count: dots walk the ways with the least turning, about 800 m.'
  if (lens === 'move') {
    const ink = paper ? 'Black' : 'White'
    const black = live && !live.failed ? { transit: ` ${ink}: buses, trams.`, bikes: ` ${ink}: bikes to hire.`, taxis: ` ${ink}: free taxis.` }[FLEETS[rootId(city.id)].kind] : ''
    return (w === undefined ? 'Reading the street network…' : w === null ? 'No street network came back.'
      : `Amber: reached on foot. Grey: not reached in time. Ring: with nothing in the way. Small circles: stops.${drawnWalk(w, lang)}${black} ${needsLine(needs, w, lang, brief)}`) + heights
  }
  if (lens === 'green') return (g === undefined ? 'Reading the satellite land cover…' : g === null ? 'No land cover data came back.'
    : b === null ? 'Dark: trees. Light: grass, shrubs. ESA 2021. No building outlines.'
      : 'Dark: trees. Light: grass, shrubs. Near: 300 m from 0.5 ha of green. ESA 2021, Overture Maps.') + heights
  return (b === undefined ? 'Reading building outlines…' : b === null ? 'No building outlines came back. Nothing is drawn.'
    : `${b.tracedPct >= 1 ? `${Math.round(b.tracedPct)}% traced by machine. ` : ''}OpenStreetMap, Overture Maps, ${new Date(b.coverage.osmDate).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}. ${heightLine(b, lang)}.${heights}`)
    + (g === null ? ' No land cover data.' : '')
}

/** The same for a ground with something on top of it: what the line above leaves unsaid. */
function groundLine(ground: Ground | null, form: CityForm, city: CityConfig, lang: EmbedLang = LANG): string {
  if (!ground) return ''
  const whole = ground === 'shade' ? !!form.shade && form.shade.known >= 0.5 : !!form.buildings && !!form.green
  if (!whole) return ` ${formLine(ground, form, false, city, null, true, 'through', lang)}`
  if (lang !== 'en') return ground === 'shade' && form.shade ? ` ${otherLine('shade', form, false, city, null, 'through', lang)}` : ''
  return ground === 'shade' && form.shade ? ` Heights for ${(form.shade.coverage.total - form.shade.coverage.unknown).toLocaleString('en')} of ${form.shade.coverage.total.toLocaleString('en')} buildings${form.shade.coverage.satellite + (form.shade.coverage.estimated ?? 0) ? ', some estimated' : ''}. Grey buildings: assumed ${LOW_HOUSE_M} m.` : ''
}

// ─────────────────────────────────────────────────────────────────────────────
// Single map pane
// ─────────────────────────────────────────────────────────────────────────────
export function CompareMapPane({
  state, onChange, onRemove, onExplore, cities, tokenAvailable, index, canRemove, trafficOn, live, liveLoading, cityElement, ground, over, flow, minutes, hour, weather, around = 'streets', isPrimary,
  view3d, viewFor, onHome, onCity, sky, onMap, onPaneReadout, highlighted, cooperative, walkInstead, noteLang, widest = 0, contours = false, onTerrain,
}: {
  state:          PaneState
  onChange:       (next: PaneState) => void
  onRemove:       () => void
  onExplore:      () => void
  cities:         CityConfig[]
  tokenAvailable: boolean
  index:          number
  canRemove:      boolean
  trafficOn:      boolean
  live:           CompareSnapshot | null
  liveLoading:    boolean
  cityElement:    CityElement | 'all' | null
  ground:         Ground | null
  over:           Structure | null
  flow:           Flow
  minutes:        number
  hour:           number
  weather:        WeatherChoice
  /** What surrounds the measured square on a drawn ground. */
  around?:        Around
  isPrimary:      boolean
  view3d:         boolean
  /** The camera for `city` now: the shared view when linked, else its own
   *  centre, at `mpp` or its usual scale. */
  viewFor:        (city: CityConfig, mpp?: number) => CameraView
  /** Send this pane (every pane, when linked) back to its centre at `mpp`, or
   *  at the usual scale when no figure is given. */
  onHome:         (id: number, mpp?: number) => void
  /** This pane now shows another city: put its camera and zoom limits there. */
  onCity:         (id: number, mpp?: number) => void
  sky:            Sky | null
  onMap:          (id: number, map: MapLibreMap | null) => void
  onPaneReadout:  (cityId: string, data: PaneReadoutData) => void
  highlighted?:   boolean
  /** Inside another page: one finger or the wheel scrolls that page, not the map. */
  cooperative?:   boolean
  /** The walk with imagined links, shown in place of the real one. */
  walkInstead?:   CityWalk | null
  noteLang?:      NoteLang
  /** Metres across the widest square among linked maps: one scale has to hold it. */
  widest?:        number
  /** Contour overlay. Off unless Compare asks; embeds stay unchanged. */
  contours?:      boolean
  onTerrain?:     (cityId: string, terrain: PlaceTerrain | null | undefined) => void
}) {
  const lineLang: EmbedLang = noteLang ?? LANG
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef       = useRef<MapLibreMap | null>(null)
  const curBasemap   = useRef(state.basemap)
  const curDate      = useRef(state.date)
  const curCity      = useRef(state.cityId)
  const trafficOnRef = useRef(trafficOn)
  // Whether the pane is currently zoomed into a study window rather than the
  // city view. Used to put the camera back when City image is switched off.
  const wasStudy = useRef<number | null>(null)
  /** The scale that last fitted the measured square to this pane. */
  const fitted = useRef(0)
  const refit = useRef(() => {})
  const coarse = useRef(isTemporalBasemap(state.basemap))
  const [image, setImage] = useState<CityImage | null>(null)
  const [imageError, setImageError] = useState(false)
  /** All five elements, quickly: undefined while it is read, null when nothing came back. */
  const [whole, setWhole] = useState<WholeImage | null>()
  /** What joins and what divides is slow to measure, so only one element at a time asks for it. */
  const measured = !!cityElement && cityElement !== 'all'
  // The city-image query is a real 40–60 seconds of upstream work the first time
  // a city is asked for, then cached for 24h. Show elapsed time so a long wait
  // reads as work in progress rather than a hang — and so a user who does not
  // want to wait can go and use the satellite view instead.
  const [imageWaitMs, setImageWaitMs] = useState(0)
  const [retryImage, setRetryImage] = useState(0)
  const [captionOpen, setCaptionOpen] = useState(true)
  const [near, setNear] = useState(true)

  const listed = cities.find((c) => c.id === state.cityId) ?? cities[0]
  // A pane has one square. What is read off the ground needs 2 km of streets around
  // it, so the ground under it is drawn that far too: past 500 m it is not empty.
  const city = useMemo(() => (over && listed.side ? { ...listed, side: undefined } : listed), [listed, over])
  const temporal = isTemporalBasemap(state.basemap)
  /** Whose numbers the pane shows: the structure on top, else the ground. */
  const formLens: FormLens | null = over === 'image' ? null : over ?? ground
  const paper = ground !== null
  const squared = !!(ground || formLens)
  const study = squared ? Math.max(sideOf(city), over ? 0 : widest) : cityElement ? STUDY_WINDOW_M : null
  const real = useCityForm(city, ground, over, view3d && !city.buildings3dUrl)
  const form = walkInstead ? { ...real, walk: walkInstead, ...(walkInstead.what && { needs: false as const }) } : real
  const fleet = useFleet(rootId(city.id), formLens === 'move')
  const when = useMemo(() => (ground === 'shade' ? atLocalHour(city.timezone, hour) : new Date()), [ground, hour, city, view3d])
  const sun = useMemo(() => sunAt(when, city.center), [when, city])
  /** What falls in front of this map: only over the photo, and only in 3D. */
  const effects = view3d && !paper && weather !== 'off'
  const falling: Weather | undefined = !effects ? undefined : weather === 'live' ? weatherNow(live?.weather) : weather
  const now = useRef<FormNow>({ minutes, tracks: [], sun, flow })
  now.current = { sun, minutes, flow, tracks: fleet ? inSquare(city, fleet.tracks) : [] }
  const outlines = ground === 'shade' ? form.shade : ground || !city.buildings3dUrl ? form.buildings : undefined
  // A long note takes one line of the map until it is asked for.
  const [noteOpen, setNoteOpen] = useState(false)
  const [terrain, setTerrain] = useState<PlaceTerrain | null | undefined>(undefined)
  const [typing, setTyping] = useState(false)
  const folds = formLens && ground === 'shade' ? !!form.shade : !formLens && (!!city.buildings3dUrl || !!outlines)
  const fleetSummary = useMemo(() => (formLens === 'move' ? liveRow(city, fleet) : null), [city, fleet, formLens])
  useEffect(() => {
    onPaneReadout(city.id, {
      buildings: form.buildings,
      green: form.green,
      walk: form.walk,
      stops: form.stops,
      shade: form.shade,
      syntax: form.syntax,
      needs: form.needs || undefined,
      fleetSummary,
      image,
      whole,
    })
  }, [city.id, form.buildings, form.green, form.walk, form.stops, form.shade, form.syntax, form.needs, fleetSummary, image, whole, onPaneReadout])
  // The square stays whole when the pane changes size or tilts, unless the
  // reader has moved the map: then it is theirs.
  refit.current = () => {
    const map = mapRef.current
    if (!map || !study || !squared) return
    const { lng, lat } = map.getCenter()
    const at = toGround({ center: [lng, lat], zoom: map.getZoom(), bearing: 0, pitch: 0 }, city.center)
    const fit = studyScale(map, study, view3d)
    const close = (mpp: number) => Math.abs(at.mpp / mpp - 1) < 0.03
    if (Math.hypot(at.east, at.north) > 10 * at.mpp || !(close(fitted.current) || close(fit))) return
    fitted.current = fit
    onHome(state.id, fit)
  }
  // In someone else's page the square is fitted under the figures, which grow when they arrive.
  useEffect(() => {
    const bar = EMBED && containerRef.current?.parentElement?.querySelector('.split-pane-stats')
    if (!bar) return
    const ro = new ResizeObserver(() => refit.current())
    ro.observe(bar)
    return () => ro.disconnect()
  }, [formLens])
  const imageFeatures = image?.collection.features.filter((feature) => feature.properties?.kind === cityElement) ?? []

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const def = getBasemapDef(state.basemap, state.date)
    const map = new MapLibreMap({
      container: containerRef.current,
      style: def.style,
      ...viewFor(city),
      minZoom: zoomForScale(city.center[1], WIDEST_MPP),
      maxZoom: zoomForScale(city.center[1], CLOSEST_MPP),
      renderWorldCopies: false,
      cooperativeGestures: cooperative,
      locale: cooperative ? Object.fromEntries(Object.entries({ WindowsHelpText: 'Use ctrl + scroll to zoom the map', MacHelpText: 'Use ⌘ + scroll to zoom the map', MobileHelpText: 'Use two fingers to move the map' })
        .map(([k, v]) => [`CooperativeGesturesHandler.${k}`, t(v)])) : undefined,
      attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })
    mapRef.current = map
    keepNamesSingle(map)
    map.addControl(new ScaleControl({ maxWidth: 90 }), 'bottom-left')
    map.getContainer().addEventListener('click', (e) => {
      if ((e.target as Element).closest('.maplibregl-ctrl-attrib-button')) map.getContainer().dataset.creditsAsked = '1'
    }, true)
    // Credits show on open, then fold to the ⓘ so they stop covering the map.
    // On narrow phone viewports, fold immediately and after tiles attach.
    const narrowFold = () => foldCredits(map)
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 480
    if (isNarrow) {
      narrowFold()
      map.on('sourcedata', narrowFold)
    }
    const folding = setTimeout(() => {
      narrowFold()
      if (isNarrow) map.off('sourcedata', narrowFold)
    }, isNarrow ? 2500 : 6000)
    const unwire = wireBuildingPopup(map)
    map.on('moveend', () => setNear(map.getZoom() >= BUILDINGS_FROM_ZOOM))
    onMap(state.id, map)
    // Re-apply the traffic overlay after every basemap/lens swap (setStyle wipes
    // added layers). 'styledata' fires when the new style settles; applyTraffic
    // self-guards on isStyleLoaded() and is idempotent, so repeat calls are safe.
    map.on('styledata', () => applyTraffic(map, trafficOnRef.current))
    const ro = new ResizeObserver(() => { map.resize(); refit.current() })
    ro.observe(containerRef.current)
    return () => { clearTimeout(folding); if (isNarrow) map.off('sourcedata', narrowFold); ro.disconnect(); unwire(); onMap(state.id, null); map.remove(); mapRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!cityElement) return
    let live = true
    setWhole(undefined)
    fetchWholeImage(city).then((w) => { if (live) setWhole(w) }, () => { if (live) setWhole(null) })
    return () => { live = false }
  }, [city, !!cityElement, retryImage])

  useEffect(() => {
    if (!measured) return
    let cancelled = false
    setImage(null)
    setImageError(false)
    setImageWaitMs(0)
    // Tick while waiting so the elapsed figure is honest rather than frozen.
    const startedAt = Date.now()
    const tick = setInterval(() => {
      if (!cancelled) setImageWaitMs(Date.now() - startedAt)
    }, 1000)
    fetchCityImage(city).then((result) => { if (!cancelled) { setImage(result); setImageWaitMs(0) } })
      .catch(() => { if (!cancelled) { setImageError(true); setImageWaitMs(0) } })
    return () => { cancelled = true; clearInterval(tick) }
  }, [city.id, measured, retryImage])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !cityElement) return
    const draw = () => {
      if (!map.getStyle()) return // `style.load` calls again
      if (!measured || !image) {
        const features = (whole?.collection.features ?? []).filter((f) => !measured || f.properties?.kind === cityElement)
        drawWholeImage(map, { type: 'FeatureCollection', features }, paper)
        return
      }
      if (!map.getSource('city-image')) map.addSource('city-image', {
        type: 'geojson', data: image.collection,
        attribution: '© OpenStreetMap contributors',
      })
      else (map.getSource('city-image') as import('maplibre-gl').GeoJSONSource).setData(image.collection)
      if (!map.getLayer('city-image-context')) map.addLayer({ id: 'city-image-context', source: 'city-image', type: 'line', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#cfd6d8', 'line-width': 1, 'line-opacity': 0.7 } })
      const filter: import('maplibre-gl').FilterSpecification = ['==', ['get', 'kind'], cityElement]

      // ── Barrier vs seam (Lynch p.63–64) ──────────────────────────────────
      // An edge the city uses and an edge the city works around are the same
      // line on a map. Splitting them here is the whole point of this lens: a
      // seam is drawn solid and stitched with the roads that meet it; a barrier
      // is dashed and severed, because nothing meets it.
      const NEVER: import('maplibre-gl').FilterSpecification = ['==', ['get', 'kind'], '__never__']
      const edgesLens = cityElement === 'edges'
      const pathsLens = cityElement === 'paths'
      // Seams keep the highlight layer; barriers move to their own. Everything
      // that is not the Edges lens keeps the original single-layer behaviour.
      const seamFilter: import('maplibre-gl').FilterSpecification = edgesLens
        ? ['all', filter, ['!=', ['get', 'structure'], 'barrier']]
        : pathsLens
          ? ['all', filter, ['==', ['get', 'structure'], 'linked']]
          : filter
      const barrierFilter: import('maplibre-gl').FilterSpecification = edgesLens
        ? ['all', filter, ['==', ['get', 'structure'], 'barrier']]
        : pathsLens
          ? ['all', filter, ['!=', ['get', 'structure'], 'linked']]
          : NEVER

      // ── Path detachment (Lynch p.56–61) ───────────────────────────────────
      // A path can be the longest line in the window and still not be in the
      // city: prominent, and cut off. Those are drawn severest of all, because
      // "high capacity, low image value" is the finding — a long detached
      // street is the thing a planner is looking for, not a defect.
      const detachedFilter: import('maplibre-gl').FilterSpecification = pathsLens
        ? ['all', filter, ['==', ['get', 'structure'], 'detached']]
        : NEVER

      // Casing under the highlighted element. Without it a 3px brown line
      // disappears into satellite and street tiles; the casing is what makes
      // the same overlay readable over imagery and over a pale basemap.
      if (!map.getLayer('city-image-casing')) map.addLayer({ id: 'city-image-casing', source: 'city-image', type: 'line', filter: seamFilter, paint: { 'line-color': '#f7f5f0', 'line-width': 6, 'line-opacity': 0.85 } })
      else map.setFilter('city-image-casing', seamFilter)
      if (!map.getLayer('city-image-lines')) map.addLayer({ id: 'city-image-lines', source: 'city-image', type: 'line', filter: seamFilter, paint: { 'line-color': '#8a4b08', 'line-width': 3.4, 'line-opacity': 0.95 } })
      else { map.setFilter('city-image-lines', seamFilter); map.setPaintProperty('city-image-lines', 'line-width', edgesLens ? 3.4 : 3) }

      if (!map.getLayer('city-image-barrier')) map.addLayer({ id: 'city-image-barrier', source: 'city-image', type: 'line', filter: barrierFilter, paint: { 'line-color': '#243138', 'line-width': 2.4, 'line-dasharray': [1.2, 2.6], 'line-opacity': 0.95 } })
      else map.setFilter('city-image-barrier', barrierFilter)

      // Detached paths sit on top of the severed band, heavier and more open,
      // so "long and unjoined" reads differently from "short and unjoined"
      // without needing a legend to tell them apart.
      if (!map.getLayer('city-image-detached')) map.addLayer({ id: 'city-image-detached', source: 'city-image', type: 'line', filter: detachedFilter, paint: { 'line-color': '#141b20', 'line-width': 3.6, 'line-dasharray': [3.2, 3.2], 'line-opacity': 0.95 } })
      else map.setFilter('city-image-detached', detachedFilter)

      // The roads that meet each edge, so a seam reads as stitching. Without
      // them the distinction is a label; with them it is the evidence.
      const crossingFilter: import('maplibre-gl').FilterSpecification = edgesLens
        ? ['==', ['get', 'kind'], 'crossings']
        : NEVER
      if (!map.getLayer('city-image-crossings')) map.addLayer({ id: 'city-image-crossings', source: 'city-image', type: 'circle', filter: crossingFilter, paint: { 'circle-color': '#c9761f', 'circle-radius': 2.2, 'circle-stroke-color': '#f7f5f0', 'circle-stroke-width': 0.8, 'circle-opacity': 0.9 } })
      else map.setFilter('city-image-crossings', crossingFilter)

      // Junction places. A detachment verdict with no visible crossing is a
      // claim; a long street with nothing meeting it on screen is a picture of
      // one. Junctions of four or more branches are drawn larger, because
      // Lynch's own rule is that those are the ones that give people trouble.
      const junctionFilter: import('maplibre-gl').FilterSpecification = pathsLens
        ? ['==', ['get', 'kind'], 'junctions']
        : NEVER
      if (!map.getLayer('city-image-junctions')) map.addLayer({ id: 'city-image-junctions', source: 'city-image', type: 'circle', filter: junctionFilter, paint: { 'circle-color': '#c9761f', 'circle-radius': 2.2, 'circle-stroke-color': '#f7f5f0', 'circle-stroke-width': 0.8, 'circle-opacity': 0.85 } })
      else map.setFilter('city-image-junctions', junctionFilter)
      const busyJunctionFilter: import('maplibre-gl').FilterSpecification = pathsLens
        ? ['all', junctionFilter, ['>=', ['get', 'degree'], 4]]
        : NEVER
      if (!map.getLayer('city-image-junctions-busy')) map.addLayer({ id: 'city-image-junctions-busy', source: 'city-image', type: 'circle', filter: busyJunctionFilter, paint: { 'circle-color': '#b3341f', 'circle-radius': 4.6, 'circle-stroke-color': '#f7f5f0', 'circle-stroke-width': 1.2, 'circle-opacity': 0.95 } })
      else map.setFilter('city-image-junctions-busy', busyJunctionFilter)

      // ── Node image against node function (Lynch p.72–76) ────────────────────
      // Scollay Square was the switch point at Beacon Hill and could not be
      // remembered in any concrete way; Copley Square was less important and
      // very sharply imaged. Drawn here so the two are different colours:
      // function without anything to recognise is the one worth stopping for.
      const nodesLens = cityElement === 'nodes'
      const verdictFilter: import('maplibre-gl').FilterSpecification = nodesLens
        ? ['==', ['get', 'kind'], 'junctions']
        : NEVER
      if (!map.getLayer('city-image-node-verdict')) map.addLayer({
        id: 'city-image-node-verdict', source: 'city-image', type: 'circle', filter: verdictFilter,
        paint: {
          'circle-color': ['match', ['get', 'verdict'],
            'shapeless', '#b3341f',      // works hard, nothing to recognise
            'anchored', '#8a4b08',       // works hard and you can see it
            'memorable', '#c9761f',      // seen clearly, does less
            '#5a6a72'],                  // quiet: an ordinary crossing
          'circle-radius': ['match', ['get', 'verdict'], 'shapeless', 6.5, 'anchored', 5, 'memorable', 4.5, 3],
          'circle-stroke-color': '#f7f5f0', 'circle-stroke-width': 1.4, 'circle-opacity': 0.95,
        },
      })
      else map.setFilter('city-image-node-verdict', verdictFilter)
      if (!map.getLayer('city-image-points')) map.addLayer({ id: 'city-image-points', source: 'city-image', type: 'circle', filter: ['all', filter, ['==', ['geometry-type'], 'Point']], paint: { 'circle-color': '#8a4b08', 'circle-radius': cityElement === 'districts' ? 9 : 5, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } })
      else map.setFilter('city-image-points', ['all', filter, ['==', ['geometry-type'], 'Point']])
      arrange(map)
    }
    // As keepForm does: tiles still on their way are no reason to wait.
    map.on('style.load', draw)
    try { draw() } catch { /* style mid-swap: `style.load` calls again */ }
    return () => { map.off('style.load', draw); try { clearImage(map) } catch { /* the map is gone, or its style is being replaced */ } }
  }, [image, whole, cityElement, paper])

  // Toggle traffic without changing the basemap
  useEffect(() => {
    trafficOnRef.current = trafficOn
    const map = mapRef.current
    if (!map) return
    if (map.isStyleLoaded()) applyTraffic(map, trafficOn)
    else map.once('idle', () => applyTraffic(map, trafficOnRef.current))
  }, [trafficOn])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (study) {
      // Keep the basemap. This used to replace the whole style with a flat
      // background so the OSM proxies stood alone as evidence. That bought
      // nothing legible — and when a read failed it left half the screen as an
      // empty void while the caption claimed "the satellite view underneath is
      // unaffected". The proxies still need somewhere to sit, and the basemap
      // is real, labelled context rather than a claim about the city image.
      // Frame the 4 km study window on entering; after that the view is the
      // reader's, across lenses and city changes alike.
      if (wasStudy.current !== study) onHome(state.id, fitted.current = studyScale(map, study, view3d && squared))
      wasStudy.current = study
      return
    }
    const leavingStudyWindow = wasStudy.current !== null
    wasStudy.current = null
    const bmChanged = curBasemap.current !== state.basemap
    const dtChanged = curDate.current !== state.date
    // Reload the basemap only when it actually changed. Leaving a study window
    // is just a camera move — the style never left.
    if (bmChanged || (temporal && dtChanged)) {
      curBasemap.current = state.basemap
      curDate.current    = state.date
      map.setStyle(getBasemapDef(state.basemap, state.date).style)
    }
    // Changing the lens keeps the reader where they are, unless it moves between
    // street imagery and a coarse NASA lens, which are legible at different scales.
    if (leavingStudyWindow || temporal !== coarse.current) onHome(state.id, sky ? SKY_MPP : temporal ? COARSE_LENS_MPP : undefined)
    coarse.current = temporal
  }, [state.basemap, state.date, study, city.id])

  useEffect(() => {
    const map = mapRef.current
    if (!map || curCity.current === state.cityId) return
    curCity.current = state.cityId
    onCity(state.id, sky ? SKY_MPP : study ? studyScale(map, study, view3d && squared) : temporal ? COARSE_LENS_MPP : keepScale.current)
    keepScale.current = undefined
  }, [state.cityId, city.center, city.zoom])

  // Weather needs the whole region; put the street view back when it goes.
  const wasSky = useRef(false)
  useEffect(() => {
    if (sky) onHome(state.id, SKY_MPP)
    else if (wasSky.current && !study) onHome(state.id, temporal ? COARSE_LENS_MPP : undefined)
    wasSky.current = !!sky
  }, [!!sky])

  // The same 3D scene the single-city view uses.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    // Under a lens the outlines measured here are the only ones shown: the city's
    // own file covers other ground, and the numbers above would not be its numbers.
    return keepCity3D(map, !view3d ? null : ground ? { ...city, buildings3dUrl: undefined } : city, true, outlines, {
      // Under the walk, amber means streets reached in time; under shade, only light and dark mean anything.
      colour: ground === 'shade' ? ['case', ['==', ['get', 'src'], 'assumed'], '#c4c1b8', '#f3f0e6'] : formLens === 'move' || formLens === 'syntax' ? (paper ? '#a9a7a0' : '#3d4756') : undefined, when, weather: falling,
    })
  }, [view3d, city, outlines, ground, formLens, when, falling])

  useEffect(() => {
    const map = mapRef.current
    if (map && falling) return startWeather(map, falling)
  }, [falling])

  useEffect(() => refit.current(), [view3d])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !(ground || over)) return
    return keepForm(map, ground, over, city.center, { ...form, credit: FLEETS[rootId(city.id)]?.credit }, now, around, sideOf(city))
  }, [ground, over, city, form.buildings, form.green, form.walk, form.stops, form.shade, form.syntax, view3d, around])

  useEffect(() => {
    if (!contours || !ground) { setTerrain(undefined); onTerrain?.(city.id, undefined); return }
    let live = true
    setTerrain(undefined)
    fetchPlaceTerrain(city).then((t) => { if (live) { setTerrain(t); onTerrain?.(city.id, t) } }, () => { if (live) { setTerrain(null); onTerrain?.(city.id, null) } })
    return () => { live = false }
  }, [contours, ground, city, onTerrain])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !contours || !ground) return
    return keepContours(map, terrain?.contours ?? null, paper)
  }, [contours, ground, terrain, paper])

  useEffect(() => {
    if (mapRef.current && over === 'syntax') updateFlow(mapRef.current, flow, paper)
  }, [flow, over, paper])

  useEffect(() => {
    if (mapRef.current && over === 'syntax' && form.syntax) return startTraces(mapRef.current, form.syntax.trips, squareAround(city.center, FORM_WINDOW_M), paper)
  }, [over, form.syntax, city, paper])

  useEffect(() => {
    if (mapRef.current && ground === 'shade' && form.shade) updateShade(mapRef.current, form.shade, sun)
  }, [sun, ground, form.shade])

  useEffect(() => {
    const map = mapRef.current
    if (map && formLens === 'move' && map.getSource('form-fleet')) updateMove(map, form.walk, now.current, paper)
  }, [minutes, fleet, formLens, form.walk, paper])

  // The credits open by themselves when a map loads, over the square and over
  // the line that names the sources. Here they start folded behind the ⓘ.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !formLens) return
    const fold = () => foldCredits(map)
    fold()
    map.on('sourcedata', fold)
    // However long the line takes: foldCredits stops once the reader opens them.
    return () => { map.off('sourcedata', fold) }
  }, [!!formLens])

  // Panned to a neighbourhood: offer to move the measured square there.
  const [away, setAway] = useState(false)
  useEffect(() => {
    const map = mapRef.current
    if (!map || cooperative) return
    const check = () => {
      const { lng, lat } = map.getCenter()
      const at = toGround({ center: [lng, lat], zoom: map.getZoom(), bearing: 0, pitch: 0 }, city.center)
      const root = cities.find((c) => c.id === rootId(city.id))
      const far = root ? toGround({ center: [lng, lat], zoom: 0, bearing: 0, pitch: 0 }, root.center) : null
      // Further than 30 km it is not this city's ground to name.
      setAway(Math.hypot(at.east, at.north) > 250 && at.mpp <= 40 && !(far && Math.hypot(far.east, far.north) > 30_000))
    }
    check()
    map.on('moveend', check)
    return () => { map.off('moveend', check) }
  }, [city.center, cooperative])
  const keepScale = useRef<number | undefined>(undefined)
  const measureHere = () => {
    const map = mapRef.current
    if (!map) return
    const { lng, lat } = map.getCenter()
    const site = siteCity(listed, [lng, lat], cities)
    // Linked maps share their offset from centre: bring them home first.
    keepScale.current = study ? undefined : metresPerPixel(lat, map.getZoom())
    onHome(state.id, study ? studyScale(map, study, view3d && squared) : keepScale.current)
    onChange({ ...state, cityId: useCityStore.getState().addCustomCity(site, false) })
    setAway(false)
  }
  const weatherNote = effects && <span className="weather-note">{weather !== 'live' ? `Simulated ${WEATHER_NAME[weather as Weather]}, not a reading. `
    : !live?.weather ? (liveLoading || !live ? 'Reading the weather… ' : 'No weather reading came back. ')
      : `Now: ${falling ? WEATHER_NAME[falling] : 'nothing falling'}, ${Math.round(live.weather.temp)} °C. Open-Meteo. `}</span>
  const again = Object.values(form).some((part) => part === null) && <button type="button" onClick={form.retry}>{t('Try again')}</button>
  const beneath = groundLine(ground, form, city, lineLang)
  /** The city's name is its menu: the header says which city, and changes it. */
  const docked = !!formLens || !cityElement
  const name = (
    <span className="pane-name">
      <span className="pane-name-pick"><span className="pane-name-text">{city.name}</span><span aria-hidden className="pane-name-caret"> ▾</span>
        <select value={state.cityId} onChange={(e) => (e.target.value === TYPE ? setTyping(true) : onChange({ ...state, cityId: e.target.value }))} aria-label="City">
          <option value={TYPE}>⌕ Type any city…</option>
          <optgroup label="DWELLING CLUSTERS · 500 M">
            {CLUSTERS.map((c) => <option key={c.id} value={c.id}>{c.hudClockLabel} · {c.name}</option>)}
          </optgroup>
          {groupCitiesByRegion(cities.filter((c) => !isCluster(c.id))).map((g) => (
            <optgroup key={g.region} label={g.region.toUpperCase()}>
              {g.cities.map((c) => <option key={c.id} value={c.id}>{c.hudClockLabel} · {c.name}</option>)}
            </optgroup>
          ))}
        </select>
      </span>
      <button type="button" className="twin-explore pane-explore" onClick={onExplore} aria-label={`Explore ${city.name}`} title={`Open ${city.name} in full`}>↗</button>
      {over === 'move' && !EMBED && <a className="twin-explore pane-what" target="_blank" rel="noopener" title={`Add a street or a bridge to ${city.name} and measure the walk again`} href={embedUrl(listed, { ground, over, is3d: false, flow, min: minutes, hour, el: null, links: [] })}>What if?</a>}
    </span>
  )

  return (
    <div className={`split-pane ${highlighted ? 'split-pane--highlighted' : ''}`}>
      <div className="split-pane-map" ref={containerRef} />
      {sky && <PaneSky map={mapRef} sky={sky} center={city.center} />}
      {away && !sky && <>
        <i className="measure-cross" aria-hidden />
        <button type="button" className="measure-here" onClick={measureHere}>Measure here</button>
      </>}

      {typing && (
        <div className="pane-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTyping(false) }}>
          <CitySearch cities={cities} onClose={() => setTyping(false)} onPick={(c) => {
            onChange({ ...state, cityId: useCityStore.getState().addCustomCity(c, false) })
          }} />
        </div>
      )}

      {/* Pane index badge */}
      <div className="split-pane-badge">{index + 1}</div>

      {formLens ? <FormDock city={city} name={name} lens={formLens} sunlit={ground === 'shade'} form={form} minutes={minutes} hour={hour} sun={sun} live={fleet} /> : !cityElement && <PaneMetricDock city={city} name={name} live={live} loading={liveLoading} />}
      {cityElement && <div className={`city-image-caption ${captionOpen ? '' : 'city-image-caption--collapsed'}`} aria-live="polite">
        <strong>{city.name}</strong>
        <button type="button" className="city-image-caption-toggle" onClick={() => setCaptionOpen((v) => !v)} aria-expanded={captionOpen} aria-label={captionOpen ? `Collapse ${city.name} notes` : `Expand ${city.name} notes`}>{captionOpen ? '−' : '+'}</button>
        {weatherNote}
        {beneath && <small className="caption-ground">{beneath.trim()} {again}</small>}
        {/* The count line. Suppressed on the primary pane: the form strip above
            the grid is that same city's readout and already prints the split
            (linked / sparse / detached), so the caption repeating it puts two
            copies of one number on one screen. Secondary panes have no strip,
            so they keep it — otherwise a two-pane comparison would drop the
            second city's evidence entirely. */}
        {!measured && <>
          <span>{whole ? t('In 4 × 4 km: {p} km of paths, {e} km of edges, {d} districts, {n} nodes, {l} landmarks', { p: whole.amount.paths.toFixed(0), e: whole.amount.edges.toFixed(0), d: whole.amount.districts, n: whole.amount.nodes, l: whole.amount.landmarks }) : whole === null ? (LANG === 'en' ? 'Public map data unavailable — basemap unchanged' : t('No data came back.')) : LANG === 'en' ? 'Reading OpenStreetMap…' : t('Reading map data…')}</span>
          <small className="lynch-key">{CITY_ELEMENTS.map(({ id, label }) => <span key={id} data-kind={id} style={{ '--ink': LYNCH_INK[id] } as React.CSSProperties}>{t(label)}</span>)}</small>
          {whole === null && <button type="button" onClick={() => setRetryImage((value) => value + 1)}>{t('Retry')}</button>}
        </>}
        {measured && !(isPrimary && image) && <span>{imageError
          ? 'Public map data unavailable — basemap unchanged'
          : !image
            ? `Reading OpenStreetMap… ${imageWaitMs > 3000 ? `${Math.round(imageWaitMs / 1000)}s` : ''}`.trim()
            : cityElement === 'edges'
              ? `${image.edgeSummary.seam + image.edgeSummary.partial + image.edgeSummary.barrier} edge${image.edgeSummary.seam + image.edgeSummary.partial + image.edgeSummary.barrier === 1 ? '' : 's'} · ${image.edgeSummary.seam} seam${image.edgeSummary.seam === 1 ? '' : 's'}, ${image.edgeSummary.barrier} barrier${image.edgeSummary.barrier === 1 ? '' : 's'}${image.crossingsTruncated ? ' · incomplete road contacts, reads toward barrier' : image.truncated || image.edgeTruncated ? ' · limited sample' : ''}`
              : cityElement === 'paths'
              ? `${image.pathSummary.linked + image.pathSummary.sparse + image.pathSummary.detached} named path${image.pathSummary.linked + image.pathSummary.sparse + image.pathSummary.detached === 1 ? '' : 's'} · ${image.pathSummary.linked} linked, ${image.pathSummary.sparse} sparse, ${image.pathSummary.detached} detached${image.truncated ? ' · limited sample' : ''}`
              : cityElement === 'nodes'
                ? `${image.nodeSummary.anchored + image.nodeSummary.shapeless + image.nodeSummary.memorable + image.nodeSummary.quiet} junctions · ${image.nodeSummary.shapeless} do work with nothing to recognise${image.truncated ? ' · limited sample' : ''}`
                : `${imageFeatures.length} mapped ${cityElement === 'districts' ? 'place location' : 'feature'}${imageFeatures.length === 1 ? '' : 's'}${image.truncated ? ' · limited sample' : ''}`}</span>}
        {image && cityElement === 'edges' && (
          <small>
            Solid where the city meets the edge and keeps going — a seam. Dashed where nothing meets it and the city works around it — a barrier. Lynch 1960, p.63–64.
            {/* Say so when the distinction is not discriminating. An all-seam
                window is a real result, and reporting it as though the split had
                been decided would overstate what was measured. */}
            {image.edgeSummary.barrier === 0
              ? ' No edge in this window is unjoined enough to read as a barrier, so every measured edge comes back a seam.'
              : image.edgeSummary.partial === 0
                ? ' Nothing sits between the two bands in this window.'
                : ''}
          </small>
        )}
        {image && cityElement === 'paths' && (
          <small>
            Solid where other main streets join this one; dashed where none does. Side streets are not counted. A long detached street is prominent, and outside the image.
            {image.pathGrain.grained
              ? ` Alignment runs ${Math.round(image.pathGrain.concentration * 100)}% along one direction.`
              : ' The named network has no dominant direction here, so there is nothing for a path to align to.'}
            {' '}Junctions of four branches or more are marked in red — Lynch found those give people trouble. Lynch 1960, p.56–61.
          </small>
        )}
        {image && cityElement === 'nodes' && (
          <small>
            Red junctions are doing real work with nothing around them a person could name — Scollay Square, the switch point at Beacon Hill, which no one could remember beyond the subway station. Amber junctions are seen clearly whatever they do — Copley Square, less important, remembered by its buildings. Functional importance and image strength are different quantities. Lynch 1960, p.72–76.
          </small>
        )}
        {measured && imageError && <button type="button" onClick={() => setRetryImage((value) => value + 1)}>Retry</button>}
        {measured && !image && <small>{imageError ? 'What joins and what divides was not measured. The plain picture is drawn instead.' : 'Measuring what joins and what divides takes up to a minute the first time. The plain picture is drawn meanwhile.'}</small>}
        {image && measured && (
          <small>
            {[...new Set(imageFeatures.map((feature) => feature.properties?.name))]
              .filter((name): name is string => typeof name === 'string' && name.length > 0)
              .slice(0, 3)
              .join(' / ') || (
                // A truncated fetch that found nothing is NOT evidence that the
                // city lacks this element — it is evidence the sample stopped
                // before reaching it. Say which one this is.
                image.truncated
                  ? 'No match inside the retrieved sample. The read was cut off before covering the whole study window, so absence here is not absence in the city.'
                  : 'No matching features in this study window.'
              )}
          </small>
        )}
        {image && measured && <small>OSM reference · retrieved {freshnessLabel(image.fetchedAt)}{image.sourceTime ? ` · source ${image.sourceTime.slice(0, 10)}` : ' · source date unavailable'}</small>}
      </div>}

      {(formLens || (view3d && !cityElement)) && <p className={`split-pane-heights ${formLens ? 'split-pane-heights--form' : ''} ${folds && !noteOpen ? 'split-pane-heights--folded' : ''}`}>
        {weatherNote}
        <span lang={lineLang === 'zh' ? 'zh-Hans' : lineLang}>{formLens === 'figure' && form.buildings && !over ? <span className="height-key">{HEIGHT_BANDS.map((b) => <i key={b.id} style={{ background: b.ink }} title={copy(lineLang, b.label)} />)}</span> : null}{formLens ? formLine(formLens, form, view3d && ground !== 'shade', city, fleet, paper, flow, lineLang, typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches) + (over ? groundLine(ground, form, city, lineLang) : '')
          : city.buildings3dUrl || outlines ? (near || outlines ? (LANG !== 'en' && outlines ? otherHeights(outlines.coverage, city) : coverageLine(city, outlines)) : 'Zoom in to see buildings.')
          : outlines === undefined ? t('Reading building outlines…') : t('No building outlines came back. Terrain only.')}{contours && ground ? ` ${terrain === undefined ? copy(lineLang, 'Reading terrain…') : terrain === null ? copy(lineLang, 'Terrain data missing') : terrain.contours.empty === 'flat' ? `${copy(lineLang, 'No contour lines at this interval')} · ${terrain.contours.interval} m · ${copy(lineLang, TERRAIN_LABEL)}` : `${terrain.contours.interval} m · ${copy(lineLang, TERRAIN_LABEL)}${terrain.contours.partial ? ` · ${Math.round(terrain.contours.coverage * 100)}%` : ''}${terrain.contours.min != null && terrain.contours.max != null ? ` · ${Math.round(terrain.contours.min)}–${Math.round(terrain.contours.max)} m` : ''}`}` : ''}</span>
        {again}
        {folds && <button type="button" aria-expanded={noteOpen} aria-label={`What this view of ${city.name} knows`} onClick={() => setNoteOpen(!noteOpen)}>{noteOpen ? 'Less' : 'More'}</button>}
      </p>}

      {/* Close button — only shown when canRemove */}
      {canRemove && (
        <button
          className="split-pane-remove"
          onClick={onRemove}
          aria-label={`Remove pane ${index + 1}`}
          title="Remove this pane"
        >✕</button>
      )}

      {(!docked || !study) && <div className="split-pane-controls">
        {!docked && name}

        {!study && <select
          className="split-select"
          value={state.basemap}
          onChange={(e) => onChange({ ...state, basemap: e.target.value as BasemapId })}
          aria-label="Satellite lens"
        >
          {BASEMAP_GROUPS.map((g) => (
            <optgroup key={g.label} label={g.label.toUpperCase()}>
              {g.ids.map((id) => {
                const def = getBasemapDef(id)
                const disabled = def.requiresToken && !tokenAvailable
                return (
                  <option key={id} value={id} disabled={disabled}>
                    {def.label}{def.temporal ? ' ⧗' : ''}{disabled ? ' (token)' : ''}
                  </option>
                )
              })}
            </optgroup>
          ))}
        </select>}

        {temporal && !study && (
          <div className="split-pane-date">
            <input
              className="split-date-range"
              type="range"
              min={0}
              max={MAX_BACK}
              value={MAX_BACK - daysAgo(state.date)}
              onChange={(e) => onChange({ ...state, date: dateFromDaysAgo(MAX_BACK - Number(e.target.value)) })}
              aria-label="Date"
            />
            <span className="split-date-label">{prettyDate(state.date)}</span>
          </div>
        )}
      </div>}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// SplitCompare overlay
// ─────────────────────────────────────────────────────────────────────────────

// Seeded lens presets — used when SYNC LENS is off so each new pane starts
// with a meaningfully different lens (with SYNC LENS on, panes copy pane 1).
const DEFAULT_LENSES: BasemapId[] = [
  'nasa-true-color', 'nasa-ndvi', 'nasa-surface-temp', 'nasa-aerosol',
  'esri-imagery', 'nasa-nightlights', 'sentinel-cloudless', 'nasa-co',
]

/** From here up the top bar has room for Compare's own controls, so there is no bottom bar. */
const WIDE = '(min-width: 1280px)'
const watchWide = (changed: () => void) => { const q = matchMedia(WIDE); q.addEventListener('change', changed); return () => q.removeEventListener('change', changed) }

export function SplitCompare() {
  const wide = useSyncExternalStore(watchWide, () => matchMedia(WIDE).matches)
  const [embedCopied, setEmbedCopied] = useState<string | null>(null)
  // The top bar is rendered by App, before this lazy chunk mounts.
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => setSlot(document.getElementById('topbar-console')), [])
  const customCities = useCityStore((s) => s.customCities)
  const activeCity   = useCityStore((s) => s.activeCity)
  const compareSet   = useCityStore((s) => s.compareSet)
  const setSplitOpen = useUIStore((s) => s.setSplitOpen)
  const activeDate   = useUIStore((s) => s.activeDate)
  const ground    = useUIStore((s) => s.compareGround)
  const setGround = useUIStore((s) => s.setCompareGround)
  const over      = useUIStore((s) => s.compareOver)
  const setOver   = useUIStore((s) => s.setCompareOver)
  const contours  = useUIStore((s) => s.compareContours)
  const setContours = useUIStore((s) => s.setCompareContours)
  const sky       = useUIStore((s) => s.compareSky)
  const setSky    = useUIStore((s) => s.setCompareSky)
  const flow      = useUIStore((s) => s.compareFlow)
  const setFlow   = useUIStore((s) => s.setCompareFlow)
  const compareElement    = useUIStore((s) => s.compareElement)
  const setCompareElement = useUIStore((s) => s.setCompareElement)
  const compare3d         = useUIStore((s) => s.compare3d)
  const setCompare3d      = useUIStore((s) => s.setCompare3d)
  const compareMinutes    = useUIStore((s) => s.compareMinutes)
  const setCompareMinutes = useUIStore((s) => s.setCompareMinutes)
  const setComparePaneCities = useUIStore((s) => s.setComparePaneCities)

  // Includes the active city, not only the atlas and the saved custom ones. A
  // city found through search lives ephemerally in `activeCity` and is in
  // neither list, so a pane holding its id resolved to `cities[0]` — the pane
  // silently became Bangkok and the button that opened it kept saying "View
  // city" over a map of somewhere else entirely.
  const cities         = useMemo(
    () => {
      const listed = [...CITIES, ...CLUSTERS, ...customCities]
      return listed.some((c) => c.id === activeCity.id) ? listed : [...listed, activeCity]
    },
    [customCities, activeCity],
  )
  const tokenAvailable = hasMapboxToken()
  const today          = activeDate || todayStr()

  // Live traffic overlay — applied to every pane at once (needs the Mapbox token)
  const [trafficOn, setTrafficOn] = useState(false)
  const [syncLens, setSyncLens] = useState(true)
  // Map-first: the notes rail is open on wide screens, tucked away on phones.
  const [notesOpen, setNotesOpen] = useState(() => window.innerWidth >= 768 && !matchMedia('(max-width: 1100px) and (orientation: landscape)').matches)
  const [noteLang, setNoteLang] = useState<NoteLang>(LANG === 'th' || LANG === 'zh' ? LANG : 'en')
  const [methodOpen, setMethodOpen] = useState(false)
  const [taking, setTaking] = useState<'geojson' | 'png' | 'cad' | null>(null)
  const [cadOpen, setCadOpen] = useState(false)
  const [cadMode, setCadMode] = useState<VerticalMode>('terrain')
  const [cadNote, setCadNote] = useState('')
  const [cadError, setCadError] = useState('')
  const [cadBusy, setCadBusy] = useState(false)
  const [terrainByCity, setTerrainByCity] = useState<Record<string, PlaceTerrain | null | undefined>>({})
  const cadExportRef = useRef<HTMLButtonElement>(null)
  const cadPanelRef = useRef<HTMLDivElement>(null)
  const onTerrain = useCallback((cityId: string, terrain: PlaceTerrain | null | undefined) => {
    setTerrainByCity((prev) => (prev[cityId] === terrain ? prev : { ...prev, [cityId]: terrain }))
  }, [])
  const [liveByCity, setLiveByCity] = useState<Record<string, CompareSnapshot>>({})
  const [liveLoading, setLiveLoading] = useState(false)
  const [xMetric, setXMetric] = useState<CompareMetricId>('green')
  const [yMetric, setYMetric] = useState<CompareMetricId>('gdp-pc')
  const [explorerCityId, setExplorerCityId] = useState<string | null>(null)
  const [highlightedCityId, setHighlightedCityId] = useState<string | null>(null)
  const [shareCopied, setShareCopied] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const formLens: FormLens | null = over === 'image' ? null : over ?? ground
  const cityElement = over === 'image' ? compareElement : null
  const minutes = compareMinutes
  const hour = useUIStore((s) => s.compareHour)
  const setHour = useUIStore((s) => s.setCompareHour)
  // How someone likes their squares framed is theirs, not the link's: kept on their own device.
  const [around, setAround] = useState<Around>(() => {
    try { const kept = localStorage.getItem('cityhub.around'); return kept === 'photo' || kept === 'blank' ? kept : 'streets' } catch { return 'streets' }
  })
  const pickAround = (a: Around) => { setAround(a); try { localStorage.setItem('cityhub.around', a) } catch { /* private window */ } }
  const weather = useUIStore((s) => s.compareWeather)
  const setWeather = useUIStore((s) => s.setCompareWeather)
  const setMinutes = setCompareMinutes
  const view3d = compare3d
  const setView3d = setCompare3d
  const [paneDataByCity, setPaneDataByCity] = useState<Record<string, PaneReadoutData>>({})
  const onPaneReadout = useCallback((cityId: string, data: PaneReadoutData) => {
    setPaneDataByCity((prev) => {
      const cur = prev[cityId]
      if (
        cur &&
        cur.buildings === data.buildings &&
        cur.green === data.green &&
        cur.walk === data.walk &&
        cur.stops === data.stops &&
        cur.shade === data.shade &&
        cur.syntax === data.syntax &&
        cur.needs === data.needs &&
        cur.fleetSummary?.[0] === data.fleetSummary?.[0] &&
        cur.fleetSummary?.[1] === data.fleetSummary?.[1] &&
        cur.fleetSummary?.[2] === data.fleetSummary?.[2] &&
        cur.whole === data.whole &&
        cur.image === data.image
      ) return prev
      return { ...prev, [cityId]: data }
    })
  }, [])
  // Everyone sets off at once, in every city: a minute of walking every third of a second.
  const [walking, setWalking] = useState(false)
  useEffect(() => {
    if (!walking) return
    if (minutes >= MAX_MINUTES || formLens !== 'move') { setWalking(false); return }
    const step = setTimeout(() => setMinutes(minutes + 1), 330)
    return () => clearTimeout(step)
  }, [walking, minutes, formLens, setMinutes])
  // The day goes by in every city at once, each on its own clock.
  const [passing, setPassing] = useState(false)
  useEffect(() => {
    if (!passing) return
    if (hour >= 18 || ground !== 'shade') { setPassing(false); return }
    const step = setTimeout(() => setHour(hour + 1), 600)
    return () => clearTimeout(step)
  }, [passing, hour, ground, setHour])
  // Pressing what is on takes it off again.
  const pickGround = (g: Ground) => setGround(ground === g ? null : g)
  const pickOver = (o: Structure) => setOver(over === o ? null : o)
  useEffect(() => {
    const timer = setInterval(() => setRefreshTick((tick) => tick + 1), 10 * 60_000)
    return () => clearInterval(timer)
  }, [])

  // Seed panes from URL deep-link when present, then pinned compareSet, else
  // pair the active city with Kranj (or next available city).
  const [panes, setPanes] = useState<PaneState[]>(() => {
    const urlIds = useUIStore.getState().comparePaneCities
    const fromUrl = urlIds
      .map((id) => cities.find((city) => city.id === id))
      .filter((city): city is CityConfig => !!city)
      .slice(0, 8)
    const pinned = compareSet
      .map((id) => cities.find((city) => city.id === id))
      .filter((city): city is CityConfig => !!city)
      .slice(0, 8)
    const seeded = fromUrl.length >= MIN_PANES
      ? fromUrl
      : pinned.length >= MIN_PANES
      ? pinned
      : [
          activeCity,
          cities.find((city) => city.id === 'kranj' && city.id !== activeCity.id)
            ?? cities.find((city) => city.id !== activeCity.id)
            ?? activeCity,
        ]
    return seeded.map((city) => ({ id: ++lastPaneId, cityId: city.id, basemap: 'esri-imagery', date: today }))
  })

  // A city picked from the bar or the search box takes the first map, unless a map
  // already shows it.
  const panePick = useUIStore((s) => s.panePick)
  useEffect(() => {
    if (!panePick) return
    setPanes((prev) => (prev.some((p) => p.cityId === panePick) ? prev : prev.map((p, i) => (i === 0 ? { ...p, cityId: panePick } : p))))
    useUIStore.getState().setPanePick(null)
  }, [panePick])

  const paneCityKey = panes.map((p) => p.cityId).join(',')
  useEffect(() => {
    setComparePaneCities(panes.map((p) => p.cityId))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paneCityKey, setComparePaneCities])

  const previousActiveCityId = useRef(activeCity.id)
  useEffect(() => {
    if (previousActiveCityId.current === activeCity.id) return
    previousActiveCityId.current = activeCity.id
    if (compareSet.length >= MIN_PANES) return
    setPanes((prev) => (prev.some((p) => p.cityId === activeCity.id) ? prev : prev.map((pane, index) => (
      index === 0 ? { ...pane, cityId: activeCity.id } : pane
    ))))
  }, [activeCity.id, compareSet.length])

  const count = panes.length

  const selectedCities = useMemo(() => {
    const ids = [...new Set(panes.map((pane) => pane.cityId))]
    return ids.map((id) => cities.find((city) => city.id === id)).filter((city): city is CityConfig => !!city)
  }, [panes, cities])

  const selectedCityKey = selectedCities.map((city) => city.id).join('|')

  /** Weather and air are asked for only while something on screen shows them: the
   *  satellite docks and their diagrams, live weather over the photo, a city's explorer. */
  const showsLive = (!formLens && !cityElement) || explorerCityId !== null || (view3d && !ground && weather === 'live')

  useEffect(() => {
    if (!showsLive) return
    let cancelled = false
    let done = false
    // cachedFetch can resolve from cache almost immediately — only show the
    // loading dots when the fetch is still pending a macrotask later.
    const loadingTimer = setTimeout(() => { if (!cancelled && !done) setLiveLoading(true) }, 0)
    Promise.all(selectedCities.map(async (city) => {
      const [lng, lat] = city.center
      const aqiKey = `openmeteo/aqi/${lat.toFixed(3)},${lng.toFixed(3)}`
      const weatherKey = `openmeteo/weather/${lat.toFixed(3)},${lng.toFixed(3)}`
      const [aqiResult, weatherResult] = await Promise.allSettled([
        fetchAQI(lng, lat, city.timezone),
        fetchWeather(lng, lat, city.timezone),
      ])
      return {
        cityId: city.id,
        snapshot: {
          aqi: aqiResult.status === 'fulfilled' ? aqiResult.value : null,
          weather: weatherResult.status === 'fulfilled' ? weatherResult.value : null,
          aqiFetchedAt: aqiResult.status === 'fulfilled' ? cacheTimestamp(aqiKey) || null : null,
          weatherFetchedAt: weatherResult.status === 'fulfilled' ? cacheTimestamp(weatherKey) || null : null,
        } satisfies CompareSnapshot,
      }
    })).then((rows) => {
      if (cancelled) return
      done = true
      setLiveByCity((prev) => ({
        ...prev,
        ...Object.fromEntries(
          rows
            // Keep a previously good snapshot when both live fetches failed —
            // merging {aqi: null, weather: null} would wipe it.
            .filter((row) => !(row.snapshot.aqi == null && row.snapshot.weather == null && prev[row.cityId]))
            .map((row) => [row.cityId, row.snapshot]),
        ),
      }))
    }).finally(() => {
      done = true
      clearTimeout(loadingTimer)
      if (!cancelled) setLiveLoading(false)
    })
    return () => { cancelled = true; clearTimeout(loadingTimer) }
    // selectedCityKey is the stable identity of cities that require live data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCityKey, refreshTick, showsLive])

  // ── One camera across the panes ──────────────────────────────────────────
  // Same ground scale by default: two cities at two arbitrary zooms invite a
  // comparison of size and grain that the picture does not support.
  const [linked, setLinked] = useState(true)
  const maps = useRef(new globalThis.Map<number, MapLibreMap>())
  /** The one view every linked pane is worked out from. */
  const shared = useRef<GroundView | null>(null)
  const cityOf = new globalThis.Map(panes.map((pane) => [pane.id, cities.find((city) => city.id === pane.cityId) ?? cities[0]]))
  const now = useRef({ linked, view3d, cityOf })
  now.current = { linked, view3d, cityOf }

  /** Further out than this a building is a speck, so 3D opens closer in. */
  const forTilt = (mpp: number) => (now.current.view3d ? Math.min(mpp, 2.5) : mpp)
  const angle = () => (now.current.view3d ? { bearing: 20, pitch: 60 } : { bearing: 0, pitch: 0 })
  const homeOf = (city: CityConfig, mpp?: number): GroundView => ({
    east: 0, north: 0, ...angle(),
    mpp: mpp ?? forTilt(now.current.linked ? finestScale([...now.current.cityOf.values()]) : metresPerPixel(city.center[1], city.zoom)),
  })

  /** Move maps ourselves. Everything they announce meanwhile is ours too: a new
   *  zoom limit clamps the map, and any command cuts a flick's glide short, and
   *  both report an ordinary-looking move that must not be taken for the reader's. */
  const busy = useRef(false)
  const drive = useCallback((run: () => void) => {
    const outer = busy.current
    busy.current = true
    try { run() } finally { busy.current = outer }
  }, [])

  /** Put every linked pane where the shared view says, except the one leading. */
  const spread = useCallback((except?: number) => drive(() => {
    maps.current.forEach((map, id) => {
      const city = now.current.cityOf.get(id)
      if (id !== except && city && shared.current) map.jumpTo(fromGround(shared.current, city.center), OURS)
    })
  }), [drive])

  /** Take the shared view from the pane the reader is moving. */
  const follow = useCallback((id: number) => {
    const map = maps.current.get(id)
    const city = now.current.cityOf.get(id)
    if (!map || !city) return
    const { lng, lat } = map.getCenter()
    shared.current = toGround({ center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }, city.center)
    spread(id)
  }, [spread])

  const viewFor = useCallback((city: CityConfig, mpp?: number): CameraView => {
    if (!now.current.linked) return fromGround(homeOf(city, mpp), city.center)
    shared.current ??= homeOf(city)
    return fromGround(shared.current, city.center)
  }, [])

  const onHome = useCallback((id: number, mpp?: number) => {
    const city = now.current.cityOf.get(id)
    if (!city) return
    const home = homeOf(city, mpp)
    if (now.current.linked) { shared.current = home; spread() }
    else drive(() => maps.current.get(id)?.jumpTo(fromGround(home, city.center), OURS))
  }, [drive, spread])

  const onCity = useCallback((id: number, mpp?: number) => {
    const map = maps.current.get(id)
    const city = now.current.cityOf.get(id)
    if (!map || !city) return
    drive(() => {
      map.stop()
      map.setMinZoom(zoomForScale(city.center[1], WIDEST_MPP))
      map.setMaxZoom(zoomForScale(city.center[1], CLOSEST_MPP))
      // A cut, not a flight: a pane in mid-air has no place the others can
      // share, and flying loads a trail of tiles nobody asked to see.
      map.jumpTo(viewFor(city, mpp), OURS)
    })
  }, [drive, viewFor])

  const onMap = useCallback((id: number, map: MapLibreMap | null) => {
    if (!map) { maps.current.delete(id); return }
    maps.current.set(id, map)
    // Any move we did not make ourselves is the reader's, and leads. `moveend`
    // too: with terrain on, the map settles its height after the last `move`.
    const lead = (e: object) => { if (now.current.linked && !busy.current && !(e as { ours?: true }).ours) follow(id) }
    map.on('move', lead)
    map.on('moveend', lead)
  }, [follow])

  const toggle3d = () => {
    const next = !view3d
    setView3d(next)
  }

  // Keep camera tilt in sync with shared compare3d state (works from button and Cmd+K).
  const prev3dRef = useRef(view3d)
  useEffect(() => {
    if (prev3dRef.current === view3d) return
    prev3dRef.current = view3d
    const tilt = view3d ? { bearing: 20, pitch: 60 } : { bearing: 0, pitch: 0 }
    if (shared.current) shared.current = { ...shared.current, ...tilt, mpp: forTilt(shared.current.mpp) }
    drive(() => {
      maps.current.forEach((map) => map.stop())
      maps.current.forEach((map, id) => {
        const city = now.current.cityOf.get(id)
        const view = linked && shared.current && city ? fromGround(shared.current, city.center) : tilt
        map.easeTo({ ...view, duration: 500 }, OURS)
      })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3d])

  const shareCompare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setShareCopied(true)
      window.setTimeout(() => setShareCopied(false), 1600)
    } catch {
      // Clipboard blocked in insecure contexts / denied permission
    }
  }

  const correlationPoints = useMemo(() => {
    const xDef = METRIC_BY_ID[xMetric]
    const yDef = METRIC_BY_ID[yMetric]
    return selectedCities.flatMap((city) => {
      const live = liveByCity[city.id] ?? null
      const x = xDef.value(city, live)
      const y = yDef.value(city, live)
      return x != null && y != null && Number.isFinite(x) && Number.isFinite(y) ? [{ city, x, y }] : []
    })
  }, [selectedCities, liveByCity, xMetric, yMetric])

  const correlation = useMemo(() => {
    if (xMetric === yMetric || correlationPoints.length < 4) return null
    return pearson(correlationPoints.map((point) => point.x), correlationPoints.map((point) => point.y))
  }, [correlationPoints, xMetric, yMetric])

  const updatePane = useCallback((i: number, next: PaneState) => {
    setPanes((prev) => {
      const current = prev[i]
      const lensChanged = current.basemap !== next.basemap || current.date !== next.date
      if (syncLens && lensChanged) {
        return prev.map((pane, idx) => idx === i ? next : { ...pane, basemap: next.basemap, date: next.date })
      }
      return prev.map((pane, idx) => idx === i ? next : pane)
    })
  }, [syncLens])


  const removePane = useCallback((i: number) => {
    setPanes((prev) => {
      if (prev.length <= MIN_PANES) return prev
      return prev.filter((_, idx) => idx !== i)
    })
  }, [])

  // Esc → close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.cad-panel')) setSplitOpen(false)
      const target = e.target as HTMLElement | null
      const typing = !!target && /INPUT|SELECT|TEXTAREA/.test(target.tagName)
      if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) setNotesOpen((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSplitOpen])

  // Grid class based on count. Odd counts (from removing a pane) bucket up to the
  // next even grid; the trailing empty cell just shows the gap colour.
  const bucket = count <= 2 ? 2 : count === 3 ? 3 : count <= 4 ? 4 : count <= 6 ? 6 : 8
  const gridClass = `split-grid split-grid--${bucket}`
  const explorerCity = selectedCities.find((city) => city.id === explorerCityId)

  // One city image for the form readout, at the surface rather than per pane.
  // `fetchCityImage` caches per city centre, so this resolves from the primary
  // pane's in-flight read rather than issuing a second query.
  const primaryCity = panes[0]
    ? (cities.find((c) => c.id === panes[0].cityId) ?? CITIES[0])
    : CITIES[0]
  const [formImage, setFormImage] = useState<import('../data/city-image').CityImage | null>(null)
  const [formError, setFormError] = useState(false)
  /** One element at a time is measured in full; all five together are a picture. */
  const measured = !!cityElement && cityElement !== 'all'

  useEffect(() => {
    if (!measured) return
    let cancelled = false
    setFormImage(null)
    setFormError(false)
    fetchCityImage(primaryCity)
      .then((result) => { if (!cancelled) setFormImage(result) })
      .catch(() => { if (!cancelled) setFormError(true) })
    return () => { cancelled = true }
  }, [primaryCity.id, measured])

  const methodButton = (
        <button
          type="button"
          className={`split-count-btn ${methodOpen ? 'split-count-btn--active' : ''}`}
          aria-pressed={methodOpen}
          aria-expanded={methodOpen}
          title={copy(noteLang, 'What this lens measures')}
          onClick={() => setMethodOpen((v) => !v)}
        >Method</button>
  )
  const downloadButtons = (<>
        <button
          type="button"
          className="split-count-btn"
          disabled={!!taking}
          title={copy(noteLang, 'CAD (DXF)')}
          ref={cadExportRef}
          onClick={() => {
            document.getElementById('split-take')?.hidePopover()
            document.getElementById('split-take-phone')?.hidePopover()
            setCadOpen(true); setCadError(''); setCadNote('')
            void Promise.all(selectedCities.map((city) => fetchPlaceTerrain(city).then((t) => onTerrain(city.id, t), () => onTerrain(city.id, null))))
          }}
        >{copy(noteLang, 'CAD (DXF)')}</button>

        <button
          type="button"
          className="split-count-btn"
          disabled={!!taking}
          title={copy(noteLang, 'Take GeoJSON')}
          aria-label="GeoJSON"
          onClick={() => {
            setTaking('geojson')
            void Promise.all(selectedCities.map(readCityCooked)).then((rows) => {
              const geo = cookedGeoJSON(rows, new Date().toLocaleDateString('en-CA'))
              downloadBlob(new Blob([JSON.stringify(geo)], { type: 'application/geo+json' }), `cityhub-${selectedCities.map((c) => c.id).join('-')}.geojson`)
            }).finally(() => setTaking(null))
          }}
        >{taking === 'geojson' ? '…' : <><span className="nav-long">GeoJSON</span><span className="nav-short">JSON</span></>}</button>

        <button
          type="button"
          className="split-count-btn"
          disabled={!!taking}
          title={copy(noteLang, 'Take PNG')}
          onClick={() => {
            setTaking('png')
            void (async () => {
              for (const pane of panes) {
                const map = maps.current.get(pane.id)
                const city = cities.find((c) => c.id === pane.cityId)
                if (!map || !city) continue
                const data = paneDataByCity[city.id] ?? {}
                const legend: PngLegendItem[] = formLens === 'figure' && data.buildings
                  ? HEIGHT_BANDS.map((b) => ({ ink: b.ink, label: `${copy(noteLang, b.label)} ${heightBandCounts(data.buildings!.footprints.features)[b.id]}` }))
                  : formLens === 'move'
                    ? [{ ink: '#945200', label: copy(noteLang, '5 min') }, { ink: '#cc7700', label: copy(noteLang, '10 min') }, { ink: '#d6d4cc', label: copy(noteLang, 'not reached in 12 min') }]
                    : []
                const terrain = terrainByCity[city.id]
                if (contours && terrain?.contours) legend.push({ ink: '#5b4a32', label: `${copy(noteLang, 'Contours')} ${terrain.contours.interval} m` })
                const credit = `${formLens ? formLine(formLens, data, false, city, null, !!ground, flow, noteLang) : `© OpenStreetMap · ${city.name}`}${contours && terrain ? ` · ${terrain.packed.attribution} · ${copy(noteLang, TERRAIN_LABEL)}` : ''}`
                const blob = await panePng(map, { title: `${city.name} · ${methodNote(formLens ?? (cityElement ? 'image' : 'sat'), noteLang).lens}`, legend, credit, paper: !!ground })
                downloadBlob(blob, `cityhub-${city.id}.png`)
                await new Promise((ok) => setTimeout(ok, 400))
              }
            })().finally(() => setTaking(null))
          }}
        >{taking === 'png' ? '…' : 'PNG'}</button>
  </>)
  const takeButtons = <>{methodButton}{downloadButtons}</>
  const shareButtons = (<>
        <button
          type="button"
          className="split-count-btn split-embed-btn"
          onClick={() => {
            const code = selectedCities.map((c) => embedCode(c, { ground, over, is3d: view3d, flow, min: minutes, hour, el: cityElement })).join('\n')
            const said = (word: string) => { setEmbedCopied(word); setTimeout(() => setEmbedCopied(null), 2000) }
            Promise.resolve(navigator.clipboard.writeText(code)).then(() => said(`${selectedCities.length} COPIED`), () => said('COPY FAILED'))
          }}
          title="Copy the lines that show these cities, with these layers, on your own page"
        >{embedCopied ?? 'EMBED'}</button>

        <button
          type="button"
          className={`split-count-btn split-share-btn ${shareCopied ? 'split-count-btn--active' : ''}`}
          onClick={shareCompare}
          aria-label="Share this comparison view"
          title="Copy a link to this exact comparison"
        >{shareCopied ? 'COPIED' : 'SHARE'}</button>
  </>)

  const inBar = (bar: React.ReactElement) => (wide && slot ? (explorerCityId ? null : createPortal(bar, slot)) : bar)

  return (
    <div className="split-compare">
      <div className="city-image-nav">
        <div className="lens-strip" role="group" aria-label="Ground: one at a time">
          <span className="lens-k" aria-hidden="true">Ground</span>
          <button type="button" className="city-image-mode" aria-label="Satellite" aria-pressed={!ground} title="Satellite and spectral imagery" onClick={() => setGround(null)}>Sat<span className="nav-long">ellite</span></button>
          <button type="button" className="city-image-mode" aria-label="Figure-ground" aria-pressed={ground === 'figure'} title="Buildings black inside the square: 2 × 2 km of every city, 500 × 500 m of a dwelling cluster" onClick={() => pickGround('figure')}>Figure<span className="nav-long">-ground</span></button>
          <button type="button" className="city-image-mode" aria-pressed={ground === 'green'} title="Trees, grass and shrubs as satellites see them, measured the same way in every city" onClick={() => pickGround('green')}>Green</button>
          <button type="button" className="city-image-mode" aria-label="Sun and shade" aria-pressed={ground === 'shade'} title="Where the sun reaches the ground, hour by hour, from the buildings whose height is known" onClick={() => pickGround('shade')}>Sun</button>
        </div>
        <div className="lens-strip" role="group" aria-label="Drawn on top: one, or none">
          <span className="lens-k" aria-hidden="true">On top</span>
          <button type="button" className="city-image-mode" aria-label="City image" aria-pressed={over === 'image'} title="Kevin Lynch: the paths, edges, districts, nodes and landmarks people find their way by" onClick={() => pickOver('image')}><span className="nav-long">City </span>image</button>
          <button type="button" className="city-image-mode" aria-label="Space syntax" aria-pressed={over === 'syntax'} title="Bill Hillier: how the layout of the streets alone spreads movement over them" onClick={() => pickOver('syntax')}><span className="nav-long">Space </span>syntax</button>
          <button type="button" className="city-image-mode" aria-label="Movement" aria-pressed={over === 'move'} title="How far you get on foot from the centre, and what is moving now where the city publishes it" onClick={() => pickOver('move')}>Move<span className="nav-long">ment</span></button>
        </div>
        {/* One menu, not three buttons: a phone has two rows for all of this. A
            drawn ground has no sky over it, so its surroundings take the place. */}
        {ground ? <select className="split-select sky-pick around-pick" aria-label="Around the square" title="What surrounds the measured square" value={around} onChange={(e) => pickAround(e.target.value as Around)}>
          <option value="streets">Streets</option>
          <option value="photo">Satellite</option>
          <option value="blank">Blank</option>
        </select> : <select className="split-select sky-pick" aria-label="Sky over the region" title="Rain radar, cloud or haze over the whole region" value={sky ?? ''} onChange={(e) => setSky((e.target.value || null) as Sky | null)}>
          <option value="">Sky</option>
          {SKIES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>}
        {ground === 'shade' && <div className="walk-minutes">
          <button type="button" className="city-image-mode" aria-label="Play the day" onClick={() => { setHour(7); setPassing(true) }} title="Seven in the morning to six in the evening, on each city's own clock"><span aria-hidden="true">▶</span> Day</button>
          <div className="walk-ruler walk-ruler--hours">
            {SHADE_HOURS.map((h) => <span key={h} aria-hidden="true" data-on={h === hour}>{h}</span>)}
            <input type="range" min={7} max={18} value={hour} aria-label="Hour of the day" aria-valuetext={`${hour}:00 local time`} onChange={(e) => { setPassing(false); setHour(Number(e.target.value)) }} />
          </div>
          <output>:00<span className="nav-long"> local</span></output>
        </div>}
        {over === 'move' && <div className="walk-minutes">
          <button type="button" className="city-image-mode" aria-label="Walk" onClick={() => { setMinutes(1); setWalking(true) }} title="Set off from every centre at once"><span aria-hidden="true">▶</span> Walk</button>
          <div className="walk-ruler">
            {Array.from({ length: MAX_MINUTES }, (_, i) => i + 1).map((m) => (
              <span key={m} aria-hidden="true" data-on={m <= minutes} data-mark={m === 5 || m === 10 ? m : undefined} style={m <= minutes ? { background: walkInk(m, !!ground), color: ground && m < 9 ? '#fff' : '#04060b' } : undefined}>{m}</span>
            ))}
            <input type="range" min={1} max={MAX_MINUTES} value={minutes} aria-label="Minutes on foot" aria-valuetext={`${minutes} minutes, ${minutes * WALK_M_PER_MIN} metres`} onChange={(e) => { setWalking(false); setMinutes(Number(e.target.value)) }} />
          </div>
          <output>min<span className="nav-long">, {minutes * WALK_M_PER_MIN} m</span></output>
          <span className="walk-stop" title={copy(noteLang, 'The walk stops at 12 minutes: 15 minutes is 1,200 m, and this 2 × 2 km square only holds 1,000 m from the centre to the edge.')}>12 min · 15 n/a</span>
        </div>}
        {over === 'syntax' && <div className="flow-pick" role="group" aria-label="Movement along each street, or to it">
          <button type="button" className="city-image-mode" aria-pressed={flow === 'through'} title="Choice: how many ways between other streets pass along this one" onClick={() => setFlow('through')}>Through</button>
          <button type="button" className="city-image-mode" aria-pressed={flow === 'to'} title="Integration: how little turning reaches this street from around it" onClick={() => setFlow('to')}>To</button>
          <span className="flow-key">quiet{FLOW_INK[ground ? 'paper' : 'photo'].map((ink) => <i key={ink} style={{ background: ink }} />)}busy</span>
        </div>}
        {cityElement && <nav aria-label="Lynch city elements">{[{ id: 'all', label: 'All five' } as const, ...CITY_ELEMENTS].map((element) => <button type="button" key={element.id} aria-pressed={cityElement === element.id} onClick={() => setCompareElement(element.id)}>{element.label}</button>)}</nav>}
        {!ground && !over && <span className="city-image-intro">Choose a ground, then draw one thing on it.</span>}
        <div className="view-modes" role="group" aria-label="View">
          <button type="button" className="city-image-mode" aria-label="Same scale" aria-pressed={linked} title="Every map covers the same distance on the ground, and they move together" onClick={() => {
            setLinked(!linked)
            if (!linked) follow(panes[0].id)
          }}><span className="nav-word">Same </span>scale</button>
          <button type="button" className="city-image-mode" aria-pressed={view3d} title="Terrain, and the buildings whose height someone recorded" onClick={toggle3d}>3D</button>
          {ground && <button type="button" className="city-image-mode" aria-pressed={contours} title={copy(noteLang, TERRAIN_LABEL)} onClick={() => setContours(!contours)}>{copy(noteLang, 'Contours')}</button>}
        </div>
        {view3d && !ground && <label className="weather-pick">
          <select title="Weather over the 3D view, beta" value={weather} aria-label="Weather over the 3D view" onChange={(e) => setWeather(e.target.value as WeatherChoice)}>
            <option value="off">Weather β</option>
            <option value="live">β live now</option>
            {WEATHERS.map((w) => <option key={w} value={w}>β {WEATHER_NAME[w]}</option>)}
          </select>
        </label>}
      </div>
      {methodOpen && (() => {
        const note = methodNote(formLens ?? (cityElement ? 'image' : 'sat'), noteLang)
        return (
          <div className="method-note" lang={noteLang === 'zh' ? 'zh-Hans' : noteLang}>
            <div className="method-note-langs" role="group" aria-label="Method note language">
              {NOTE_LANGS.map((l) => <button key={l.id} type="button" className="city-image-mode" aria-pressed={noteLang === l.id} onClick={() => setNoteLang(l.id)}>{l.label}</button>)}
            </div>
            <p><strong>{note.lens}.</strong> {copy(noteLang, 'Measured')}: {note.measured} {copy(noteLang, 'Scale')}: {note.scale} {copy(noteLang, 'Cannot say')}: {note.cannot}</p>
            {contours && (() => { const t = methodNote('terrain', noteLang); return <p lang={noteLang === 'zh' ? 'zh-Hans' : noteLang}><strong>{t.lens}.</strong> {copy(noteLang, 'Measured')}: {t.measured} {copy(noteLang, 'Scale')}: {t.scale} {copy(noteLang, 'Cannot say')}: {t.cannot}</p> })()}
          </div>
        )
      })()}
      {measured && <CityFormPanel city={primaryCity} image={formImage} error={formError} />}
      {/* Provenance, not chrome. This line says what the overlay is and how far
          to trust it ("OSM proxies; coverage varies"), so it must not depend on
          a panel being opened — a reader who never finds the notes toggle would
          never learn the data is partial. It sits outside the notes panel so the
          map stays first without the caveat going with it.
          It also sits OUTSIDE .twin-map-workspace: as a flex child of that
          row-direction container it became a full-height column beside the
          maps — 489x667px for 39px of text, costing a third of the map width. */}
      {cityElement && !explorerCity && <div className="city-image-reading">{cityElement === 'all' ? <><strong>What do people find their way by?</strong><span>Open-map stand-ins. Districts are places, not boundaries; squares are missing.</span></> : <><strong>{CITY_ELEMENTS.find((element) => element.id === cityElement)?.question}</strong><span>{CITY_ELEMENTS.find((element) => element.id === cityElement)?.proxy}.</span></>} <a href="https://mitpress.mit.edu/9780262620017/the-image-of-the-city/" target="_blank" rel="noopener noreferrer">Kevin Lynch, 1960</a></div>}
      <div className="twin-map-workspace">
      <div className={gridClass}>
        {panes.map((pane, i) => (
          <CompareMapPane
            key={pane.id}
            state={pane}
            widest={linked ? Math.max(...selectedCities.map(sideOf)) : 0}
            onChange={(next) => updatePane(i, next)}
            onRemove={() => removePane(i)}
            onExplore={() => setExplorerCityId(pane.cityId)}
            cities={cities}
            tokenAvailable={tokenAvailable}
            index={i}
            canRemove={count > MIN_PANES}
            trafficOn={trafficOn}
            live={liveByCity[pane.cityId] ?? null}
            liveLoading={liveLoading}
            cityElement={cityElement}
            ground={ground}
            over={over}
            flow={flow}
            minutes={minutes}
            hour={hour}
            weather={weather}
            around={around}
            isPrimary={i === 0}
            view3d={view3d}
            viewFor={viewFor}
            onHome={onHome}
            onCity={onCity}
            sky={sky}
            onMap={onMap}
            onPaneReadout={onPaneReadout}
            highlighted={highlightedCityId === pane.cityId}
            noteLang={noteLang}
            contours={contours && !!ground}
            onTerrain={onTerrain}
          />
        ))}
      </div>
      {explorerCity && <CityTwinWorkbench key={explorerCity.id} city={explorerCity} snapshot={liveByCity[explorerCity.id] ?? null} onClose={() => setExplorerCityId(null)} onPlan={() => {
        useCityStore.getState().setActiveCity(explorerCity)
        setSplitOpen(false)
        useUIStore.getState().setPlanOpen(true)
      }} />}
      {!explorerCity && notesOpen && (
        <aside className="split-notes" aria-label="Comparison diagrams">
          <CompareDiagrams
            cities={selectedCities}
            liveByCity={liveByCity}
            paneDataByCity={paneDataByCity}
            formLens={formLens}
            ground={ground}
            over={over}
            cityElement={cityElement}
            minutes={minutes}
            onSelectMinutes={(m) => { setWalking(false); setMinutes(m) }}
            hour={hour}
            onSelectHour={(h) => { setPassing(false); setHour(h) }}
            metrics={COMPARE_METRICS}
            xMetric={xMetric}
            yMetric={yMetric}
            onChangeX={(id) => setXMetric(id as CompareMetricId)}
            onChangeY={(id) => setYMetric(id as CompareMetricId)}
            correlation={correlation}
            correlationPoints={correlationPoints}
            relationshipLabel={relationshipLabel}
            highlightedCityId={highlightedCityId}
            onHighlightCity={setHighlightedCityId}
            onExploreCity={(cityId) => setExplorerCityId(cityId)}
          />
        </aside>
      )}
      </div>

      {inBar(<div className={`split-toolbar ${wide && slot ? 'split-toolbar--top' : ''}`}>
        <span className="split-toolbar-title">CITIES</span>

        <div className="split-panel-count" role="group" aria-label="Panel count">
          {[2, 4, 6, 8].map((n) => (
            <button
              key={n}
              className={`split-count-btn ${count === n ? 'split-count-btn--active' : ''}`}
              onClick={() => {
                if (n >= 6 && typeof window !== 'undefined' && window.innerWidth <= 1100) {
                  setNotesOpen(false)
                }
                if (n > count) {
                  // Add panes up to n
                  setPanes((prev) => {
                    let next = [...prev]
                    while (next.length < n) {
                      const usedCityIds = new Set(next.map((pane) => pane.cityId))
                      const nextCity = cities.find((city) => !usedCityIds.has(city.id)) ?? cities[next.length % cities.length]
                      const lens = syncLens ? next[0].basemap : DEFAULT_LENSES[next.length % DEFAULT_LENSES.length]
                      const date = syncLens ? next[0].date : today
                      next = [...next, { id: ++lastPaneId, cityId: nextCity.id, basemap: lens, date }]
                    }
                    return next
                  })
                } else if (n < count) {
                  setPanes((prev) => prev.slice(0, n))
                }
              }}
              title={`${n} panels`}
            >
              {n}×
            </button>
          ))}
        </div>

        {!(ground || formLens || cityElement) && <button
          className={`split-count-btn split-sync-btn ${syncLens ? 'split-count-btn--active' : ''}`}
          onClick={() => {
            const next = !syncLens
            setSyncLens(next)
            if (next) {
              setPanes((prev) => prev.map((pane) => ({ ...pane, basemap: prev[0].basemap, date: prev[0].date })))
            }
          }}
          title="Keep every city on the same satellite lens and date"
          aria-label="Sync lens"
          aria-pressed={syncLens}
        >SYNC<span className="nav-long"> LENS</span></button>}

        {tokenAvailable && (
          <button
            className={`split-count-btn split-traffic-btn ${trafficOn ? 'split-count-btn--active' : ''}`}
            onClick={() => setTrafficOn((v) => !v)}
            title="Live traffic overlay — Mapbox, shown across every pane / city"
            aria-pressed={trafficOn}
          >▦ TRAFFIC</button>
        )}

        {!(wide && slot) && <>
          {methodButton}
          <button type="button" className="split-count-btn" popoverTarget="split-take-phone" aria-label={copy(noteLang, 'Export')}>{copy(noteLang, 'Export')} ▾</button>
          <div id="split-take-phone" popover="auto" className="split-take">
            {downloadButtons}
          </div>
        </>}

        <button
          type="button"
          className={`split-count-btn split-notes-btn ${notesOpen ? 'split-count-btn--active' : ''}`}
          onClick={() => setNotesOpen((v) => !v)}
          aria-pressed={notesOpen}
          title="Show or hide comparison diagrams (N)"
        >DIAGRAMS</button>

        {wide && slot ? <>
          <button type="button" className="split-count-btn" popoverTarget="split-take" onClick={(e) => {
            const menu = document.getElementById('split-take')!
            menu.style.left = `${e.currentTarget.getBoundingClientRect().left}px`
          }}>{copy(noteLang, 'Export')} ▾</button>
          <div id="split-take" popover="auto" className="split-take">
            {takeButtons}
            {shareButtons}
          </div>
        </> : shareButtons}

        <button
          className="split-toolbar-btn split-toolbar-btn--exit"
          onClick={() => setSplitOpen(false)}
          aria-label="EXIT"
          title="Exit split (Esc)"
        ><span className="nav-long">✕ </span>EXIT</button>
      </div>)}
      {cadOpen && <CadPanel
        panelRef={cadPanelRef}
        cities={selectedCities}
        lang={noteLang}
        mode={cadMode}
        setMode={setCadMode}
        terrainByCity={terrainByCity}
        note={cadNote}
        error={cadError}
        busy={cadBusy}
        imagining={Object.values(paneDataByCity).some((d) => !!d.walk && 'what' in d.walk && !!(d.walk as { what?: unknown }).what)}
        onClose={() => { setCadOpen(false); cadExportRef.current?.focus() }}
        onDownload={async (allowPartial) => {
          setCadBusy(true); setCadError(''); setTaking('cad')
          try {
            const exportedOn = new Date().toLocaleDateString('en-CA')
            const files: Array<{ name: string; text: string }> = []
            const places = []
            const missing: string[] = []
            for (const city of selectedCities) {
              const cooked = await readCityCooked(city)
              let terrain: PlaceTerrain | null = null
              try { terrain = await fetchPlaceTerrain(city) } catch { terrain = null }
              const complete = !!terrain?.complete
              const mode: VerticalMode = cadMode === 'terrain' && complete ? 'terrain' : 'flat'
              if (cadMode === 'terrain' && !complete) missing.push(`${city.name}: ${copy(noteLang, 'Terrain does not cover the whole square, so only a flat base is available and the file has no contour lines.')}`)
              const built = await buildPlaceDxfAsync(cooked, { mode, terrain, exportedOn, includeContours: complete })
              const any = cooked.buildings || cooked.walk || cooked.stops
              if (!any) missing.push(`${city.name}: no mapped layers`)
              else {
                files.push({ name: built.meta.dxf, text: built.dxf })
                places.push(built.meta)
              }
            }
            if (!files.length) { setCadError(copy(noteLang, 'Could not build the CAD file.')); return }
            if (missing.length && !allowPartial) { setCadNote(missing.join(' ')); return }
            const blob = packCadZip({ files, metadata: { places, app_version: '0.9.4', export_date: exportedOn }, zipName: cadZipName(selectedCities.map((c) => c.id)) })
            downloadBlob(blob, cadZipName(selectedCities.map((c) => c.id)))
            setCadOpen(false)
            cadExportRef.current?.focus()
          } catch {
            setCadError(copy(noteLang, 'Could not build the CAD file.'))
          } finally {
            setCadBusy(false); setTaking(null)
          }
        }}
      />}
    </div>
  )
}

function CadPanel({ panelRef, cities, lang, mode, setMode, terrainByCity, note, error, busy, imagining, onClose, onDownload }: {
  panelRef: { current: HTMLDivElement | null }
  cities: CityConfig[]
  lang: NoteLang
  mode: VerticalMode
  setMode: (m: VerticalMode) => void
  terrainByCity: Record<string, PlaceTerrain | null | undefined>
  note: string
  error: string
  busy: boolean
  imagining: boolean
  onClose: () => void
  onDownload: (allowPartial: boolean) => void
}) {
  useEffect(() => {
    const root = panelRef.current
    const first = root?.querySelector<HTMLElement>('button, input, select')
    first?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [panelRef, onClose])
  const terrainReady = cities.every((c) => terrainByCity[c.id]?.complete)
  const terrainFailed = cities.some((c) => terrainByCity[c.id] === null)
  return (
    <div className="cad-panel" role="dialog" aria-modal="true" aria-labelledby="cad-panel-title" ref={panelRef} lang={lang === 'zh' ? 'zh-Hans' : lang}>
      <strong id="cad-panel-title">{copy(lang, 'CAD (DXF)')}</strong>
      <ul>{cities.map((c) => <li key={c.id}>{c.name} · {sideOf(c)} m</li>)}</ul>
      <fieldset>
        <legend>{copy(lang, 'On terrain')} / {copy(lang, 'Flat base')}</legend>
        <label><input type="radio" name="cad-mode" checked={mode === 'terrain'} disabled={!terrainReady && cities.some((c) => terrainByCity[c.id] !== undefined)} onChange={() => setMode('terrain')} /> {copy(lang, 'On terrain')}</label>
        <label><input type="radio" name="cad-mode" checked={mode === 'flat'} onChange={() => setMode('flat')} /> {copy(lang, 'Flat base')}</label>
      </fieldset>
      {!terrainReady && <p>{terrainFailed ? copy(lang, 'Terrain data missing') : copy(lang, 'Terrain does not cover the whole square, so only a flat base is available and the file has no contour lines.')}</p>}
      {imagining && <p>{copy(lang, 'CAD file contains mapped data only.')}</p>}
      <p className="cad-live" aria-live="polite">{busy ? copy(lang, 'Reading terrain…') : error || note}</p>
      <div className="cad-actions">
        {note && !error ? <button type="button" onClick={() => onDownload(true)} disabled={busy}>{copy(lang, 'Download remaining layers')}</button>
          : <button type="button" onClick={() => onDownload(false)} disabled={busy}>{copy(lang, 'Download')}</button>}
        {error && <button type="button" onClick={() => onDownload(false)} disabled={busy}>{copy(lang, 'Retry')}</button>}
        <button type="button" onClick={onClose}>{copy(lang, 'Cancel')}</button>
      </div>
    </div>
  )
}
