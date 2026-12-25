import type { WeatherChoice } from '../lib/weather-fx'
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
  compareLens: 'figure' | 'green' | 'shade' | 'move' | 'image' | null
  compareElement: 'paths' | 'edges' | 'districts' | 'nodes' | 'landmarks'
  compare3d: boolean
  compareMinutes: number
  /** Weather drawn over the 3D view. */
  compareWeather: WeatherChoice
  setCompareWeather: (w: WeatherChoice) => void
  setCompareHour: (h: number) => void
  /** Hour on each city's own clock, 7 to 18. */
  compareHour: number
  comparePaneCities: string[]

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
  setCompareLens: (lens: 'figure' | 'green' | 'shade' | 'move' | 'image' | null) => void
  setCompareElement: (el: 'paths' | 'edges' | 'districts' | 'nodes' | 'landmarks') => void
  setCompare3d: (v: boolean) => void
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
  compareLens: null,
  compareElement: 'paths',
  compare3d: false,
  compareMinutes: 10,
  compareHour: 15,
  compareWeather: 'off',
  comparePaneCities: [],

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
  setCompareLens: (lens) => set({ compareLens: lens }),
  setCompareElement: (el) => set({ compareElement: el }),
  setCompare3d: (v) => set({ compare3d: v }),
  setCompareWeather: (w) => set({ compareWeather: w }),
  setCompareHour: (h) => set({ compareHour: Math.max(7, Math.min(18, Math.round(h))) }),
  setCompareMinutes: (m) => set({ compareMinutes: Math.max(1, Math.min(12, Math.round(m))) }),
  setComparePaneCities: (ids) => set({ comparePaneCities: ids }),
}))
