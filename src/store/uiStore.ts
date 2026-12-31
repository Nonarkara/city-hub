import type { CityElement } from '../data/city-image'
import type { Flow, Ground, Structure } from '../lib/form-layers'
import type { Sky } from '../data/sky'
import type { Weather, WeatherChoice } from '../lib/weather-fx'
import { create } from 'zustand'
import type { BasemapId } from '../config/cities'
import { defaultBasemap } from '../components/MapView'
import type { InsightTemplate } from '../components/InsightPanel'
import type { DistrictSummary } from '../hooks/useDistrictData'

interface UIStore {
  governorMode: boolean
  cmdkOpen: boolean
  insightOpen: boolean
  basemap: BasemapId
  mobileSheetOpen: boolean
  selectedDistrict: DistrictSummary | null
  appDraft: string | null
  basemapMenuOpen: boolean
  activeInsight: InsightTemplate | null
  activeDate: string
  splitOpen: boolean
  chatOpen: boolean
  actionCenterOpen: boolean
  aboutOpen: boolean
  researchOpen: boolean
  planOpen: boolean
  activeOverlays: Set<string>
  globeView: boolean
  forecastOpen: boolean
  intelOpen: boolean
  activeWadaPlateId: number
  /** What the maps stand on; null is the photo. */
  compareGround: Ground | null
  /** What is read off it, drawn on top. */
  compareOver: Structure | null
  compareFlow: Flow
  compareElement: CityElement | 'all'
  compare3d: boolean
  compareContours: boolean
  /** Weather over the region. It has its own scale, so it replaces ground and on-top. */
  compareSky: Sky | null
  setCompareSky: (sky: Sky | null) => void
  compareMinutes: number
  /** Weather drawn over the 3D view. */
  compareWeather: WeatherChoice
  /** Weather drawn over the single city. Always a simulation, so it is never saved or shared. */
  cockpitWeather: Weather | null
  setCockpitWeather: (w: Weather | null) => void
  setCompareWeather: (w: WeatherChoice) => void
  setCompareHour: (h: number) => void
  /** Hour on each city's own clock, 7 to 18. */
  compareHour: number
  comparePaneCities: string[]
  /** A city picked outside Compare, waiting for the first map to take it. */
  panePick: string | null
  setPanePick: (cityId: string | null) => void

  setGovernorMode: (v: boolean) => void
  toggleGovernorMode: () => void
  setCmdkOpen: (v: boolean) => void
  setInsightOpen: (v: boolean) => void
  setBasemap: (v: BasemapId) => void
  setMobileSheetOpen: (v: boolean) => void
  setSelectedDistrict: (d: DistrictSummary | null) => void
  setAppDraft: (d: string | null) => void
  setBasemapMenuOpen: (v: boolean) => void
  setActiveInsight: (i: InsightTemplate | null) => void
  setActiveDate: (d: string) => void
  setSplitOpen: (v: boolean) => void
  setChatOpen: (v: boolean) => void
  setActionCenterOpen: (v: boolean) => void
  setAboutOpen: (v: boolean) => void
  setResearchOpen: (v: boolean) => void
  setPlanOpen: (v: boolean) => void
  toggleOverlay: (id: string) => void
  setGlobeView: (v: boolean) => void
  setForecastOpen: (v: boolean) => void
  setIntelOpen: (v: boolean) => void
  setActiveWadaPlateId: (id: number) => void
  setCompareGround: (g: Ground | null) => void
  setCompareOver: (o: Structure | null) => void
  setCompareFlow: (f: Flow) => void
  /** Open Compare on one of its layers, with nothing else drawn. */
  openCompare: (layer: Ground | Structure) => void
  setCompareElement: (el: CityElement | 'all') => void
  setCompare3d: (v: boolean) => void
  setCompareContours: (v: boolean) => void
  setCompareMinutes: (m: number) => void
  setComparePaneCities: (ids: string[]) => void
}

export const useUIStore = create<UIStore>()((set) => ({
  governorMode: true,
  cmdkOpen: false,
  insightOpen: false,
  basemap: defaultBasemap(),
  mobileSheetOpen: false,
  selectedDistrict: null,
  appDraft: null,
  basemapMenuOpen: false,
  activeInsight: null,
  activeDate: new Date().toISOString().split('T')[0],
  // Comparison is the product's primary surface. The full single-city command
  // center remains one click away through the Compare toggle.
  splitOpen: true,
  chatOpen: false,
  actionCenterOpen: false,
  aboutOpen: false,
  researchOpen: false,
  planOpen: false,
  activeOverlays: new Set<string>(),
  globeView: false,
  forecastOpen: false,
  intelOpen: false,
  activeWadaPlateId: 2,
  compareGround: null,
  compareOver: null,
  compareFlow: 'through',
  compareElement: 'all',
  compare3d: false,
  compareContours: false,
  compareMinutes: 10,
  compareHour: 15,
  compareWeather: 'off',
  compareSky: null,
  setCompareSky: (sky) => set(sky ? { compareSky: sky, compareGround: null, compareOver: null, compare3d: false } : { compareSky: null }),
  cockpitWeather: null,
  comparePaneCities: [],
  panePick: null,
  setPanePick: (cityId) => set({ panePick: cityId }),

  setGovernorMode: (v) => set({ governorMode: v }),
  toggleGovernorMode: () => set((s) => ({ governorMode: !s.governorMode })),
  setCmdkOpen: (v) => set({ cmdkOpen: v }),
  setInsightOpen: (v) => set({ insightOpen: v }),
  setBasemap: (v) => set({ basemap: v }),
  setMobileSheetOpen: (v) => set({ mobileSheetOpen: v }),
  setSelectedDistrict: (d) => set({ selectedDistrict: d }),
  setAppDraft: (d) => set({ appDraft: d }),
  setBasemapMenuOpen: (v) => set({ basemapMenuOpen: v }),
  setActiveInsight: (i) => set({ activeInsight: i }),
  setActiveDate: (d) => set({ activeDate: d }),
  setSplitOpen: (v) => set({ splitOpen: v }),
  setChatOpen: (v) => set({ chatOpen: v }),
  setActionCenterOpen: (v) => set({ actionCenterOpen: v }),
  setAboutOpen: (v) => set({ aboutOpen: v }),
  setResearchOpen: (v) => set({ researchOpen: v }),
  setPlanOpen: (v) => set({ planOpen: v }),
  toggleOverlay: (id) => set((s) => {
    const next = new Set(s.activeOverlays)
    if (next.has(id)) next.delete(id); else next.add(id)
    return { activeOverlays: next }
  }),
  setGlobeView: (v) => set({ globeView: v }),
  setForecastOpen: (v) => set({ forecastOpen: v }),
  setIntelOpen: (v) => set({ intelOpen: v }),
  setActiveWadaPlateId: (id) => set({ activeWadaPlateId: id }),
  setCompareGround: (g) => set(g ? { compareGround: g, compareSky: null } : { compareGround: g }),
  setCompareOver: (o) => set(o ? { compareOver: o, compareSky: null } : { compareOver: o }),
  setCompareFlow: (f) => set({ compareFlow: f }),
  openCompare: (layer) => set({
    splitOpen: true,
    compareSky: null,
    compareGround: layer === 'figure' || layer === 'green' || layer === 'shade' ? layer : null,
    compareOver: layer === 'move' || layer === 'syntax' || layer === 'image' ? layer : null,
  }),
  setCompareElement: (el) => set({ compareElement: el }),
  setCompare3d: (v) => set(v ? { compare3d: v, compareSky: null } : { compare3d: v }),
  setCompareContours: (v) => set({ compareContours: v }),
  setCompareWeather: (w) => set({ compareWeather: w }),
  setCockpitWeather: (w) => set({ cockpitWeather: w }),
  setCompareHour: (h) => set({ compareHour: Math.max(7, Math.min(18, Math.round(h))) }),
  setCompareMinutes: (m) => set({ compareMinutes: Math.max(1, Math.min(12, Math.round(m))) }),
  setComparePaneCities: (ids) => set({ comparePaneCities: ids }),
}))
