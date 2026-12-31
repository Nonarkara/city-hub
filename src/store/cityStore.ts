import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CityConfig } from '../config/cities'
import { CITIES } from '../config/cities'
import { PLACES } from '../config/clusters'

interface CityStore {
  activeCity: CityConfig
  customCities: CityConfig[]
  compareMode: boolean
  compareSet: string[]

  setActiveCity: (city: CityConfig) => void
  toggleCompareCity: (cityId: string) => void
  clearCompareSet: () => void
  /** `show: false` lists it without moving the main map to it. */
  addCustomCity: (city: CityConfig, show?: boolean) => string
  removeCustomCity: (cityId: string) => void

  /** All cities = built-ins + user-added */
  allCities: () => CityConfig[]
}

export const useCityStore = create<CityStore>()(
  persist(
    (set, get) => ({
      activeCity: CITIES[0],
      customCities: [],
      compareMode: false,
      compareSet: [],

      setActiveCity: (city) => set({ activeCity: city }),

      toggleCompareCity: (cityId) => {
        const { compareSet } = get()
        const has = compareSet.includes(cityId)
        const next = has
          ? compareSet.filter((id) => id !== cityId)
          : compareSet.length >= 8
            ? compareSet
            : [...compareSet, cityId]
        set({ compareSet: next, compareMode: next.length >= 2 })
      },

      clearCompareSet: () => set({ compareSet: [], compareMode: false }),

      addCustomCity: (city, show = true) => {
        const { customCities } = get()
        const listed = [...PLACES, ...customCities]
        const same = (c: CityConfig) => Math.abs(c.center[0] - city.center[0]) < 0.15 && Math.abs(c.center[1] - city.center[1]) < 0.15
        let existing = listed.find((c) => c.id === city.id)
        // Two Springfields share a slug; the second gets its place added to it.
        if (existing && !same(existing)) {
          city = { ...city, id: `${city.id}-${city.center[1].toFixed(2)}-${city.center[0].toFixed(2)}` }
          existing = listed.find((c) => c.id === city.id)
        }
        if (existing) {
          if (show) set({ activeCity: existing })
          return existing.id
        }
        set({ customCities: [...customCities, city], ...(show ? { activeCity: city } : {}) })
        return city.id
      },

      removeCustomCity: (cityId) => {
        const { customCities, activeCity, compareSet } = get()
        const next = customCities.filter((c) => c.id !== cityId)
        const updates: Partial<CityStore> = { customCities: next }
        if (activeCity.id === cityId) {
          updates.activeCity = CITIES[0]
        }
        if (compareSet.includes(cityId)) {
          updates.compareSet = compareSet.filter((id) => id !== cityId)
        }
        set(updates)
      },

      allCities: () => {
        const { customCities } = get()
        return [...CITIES, ...customCities]
      },
    }),
    {
      name: 'city-hub-city-store',
      // customCities no longer persisted — typed cities are viewed ephemerally
      // (active for the session, never saved) so the picker never accumulates.
      // Only compare pins survive reload.
      partialize: (state) => ({
        compareSet: state.compareSet,
      }),
      // compareMode isn't persisted — derive it on rehydrate so a reload with
      // ≥2 pinned cities restores the comparison view (and its exit path).
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<CityStore>
        const compareSet = p.compareSet ?? current.compareSet
        return { ...current, ...p, compareSet, compareMode: compareSet.length >= 2 }
      },
    },
  ),
)
