/**
 * useShareableView — two-way sync between the dashboard view and the URL.
 *
 * On first mount: reads ?city=&lens=&date=&overlays=&globe=&mode=&view=&over=&flow=&el=&min=&3d=&cities=
 * and applies it, so a shared link opens the exact same view. Thereafter: mirrors
 * view state back into the URL via replaceState (no history spam).
 */
import { useEffect, useRef } from 'react'
import { PLACES } from '../config/clusters'
import { useCityStore } from '../store/cityStore'
import { useUIStore } from '../store/uiStore'
import { BASEMAPS } from '../components/MapView'
import { packCity, unpackCity } from '../lib/typed-cities'
import { parseShareView, serializeShareView } from '../lib/shareable-view'

export function useShareableView() {
  const applied = useRef(false)

  // URL → state, once
  useEffect(() => {
    if (applied.current) return
    applied.current = true
    const cs = useCityStore.getState()
    const us = useUIStore.getState()
    for (const packed of new URLSearchParams(window.location.search).getAll('typed').slice(0, 9)) {
      const city = unpackCity(packed)
      if (city) cs.addCustomCity(city, false)
    }
    const all = [...PLACES, ...useCityStore.getState().customCities]
    const parsed = parseShareView(
      window.location.search,
      BASEMAPS as string[],
      all.map((c) => c.id),
    )

    if (parsed.cityKey) {
      const city = all.find(
        (c) => c.id === parsed.cityKey || c.hudClockLabel.toLowerCase() === parsed.cityKey!.toLowerCase(),
      )
      if (city) cs.setActiveCity(city)
    } else if (parsed.cities.length >= 2) {
      const first = all.find((c) => c.id === parsed.cities[0])
      if (first) cs.setActiveCity(first)
    }

    if (parsed.lens) us.setBasemap(parsed.lens)
    if (parsed.date) us.setActiveDate(parsed.date)
    parsed.overlays.forEach((id) => us.toggleOverlay(id))
    if (parsed.globe) us.setGlobeView(true)

    if (parsed.mode === 'cockpit') {
      us.setSplitOpen(false)
    } else {
      if (parsed.ground) us.setCompareGround(parsed.ground)
      if (parsed.over) us.setCompareOver(parsed.over)
      if (parsed.flow !== 'through') us.setCompareFlow(parsed.flow)
      if (parsed.el !== 'all') us.setCompareElement(parsed.el)
      if (parsed.min !== 10) us.setCompareMinutes(parsed.min)
      if (parsed.hour !== 15) us.setCompareHour(parsed.hour)
      if (parsed.weather !== 'off') us.setCompareWeather(parsed.weather)
      if (parsed.is3d) us.setCompare3d(true)
      if (parsed.contours) us.setCompareContours(true)
      if (parsed.sky) us.setCompareSky(parsed.sky)
      if (parsed.cities.length >= 2) us.setComparePaneCities(parsed.cities)
    }
  }, [])

  // state → URL
  const activeCity        = useCityStore((s) => s.activeCity)
  const customCities      = useCityStore((s) => s.customCities)
  const basemap           = useUIStore((s) => s.basemap)
  const activeDate        = useUIStore((s) => s.activeDate)
  const activeOverlays    = useUIStore((s) => s.activeOverlays)
  const globeView         = useUIStore((s) => s.globeView)
  const splitOpen         = useUIStore((s) => s.splitOpen)
  const compareGround     = useUIStore((s) => s.compareGround)
  const compareOver       = useUIStore((s) => s.compareOver)
  const compareFlow       = useUIStore((s) => s.compareFlow)
  const compareElement    = useUIStore((s) => s.compareElement)
  const compareMinutes    = useUIStore((s) => s.compareMinutes)
  const compareHour       = useUIStore((s) => s.compareHour)
  const compareWeather    = useUIStore((s) => s.compareWeather)
  const compare3d         = useUIStore((s) => s.compare3d)
  const compareContours   = useUIStore((s) => s.compareContours)
  const compareSky        = useUIStore((s) => s.compareSky)
  const comparePaneCities = useUIStore((s) => s.comparePaneCities)

  useEffect(() => {
    const query = serializeShareView({
      cityId: activeCity.id,
      basemap,
      date: activeDate,
      overlays: activeOverlays,
      globeView,
      splitOpen,
      compareGround,
      compareOver,
      compareFlow,
      compareElement,
      compareMinutes,
      compareHour,
      compareWeather,
      compare3d,
      compareSky,
      comparePaneCities,
      compareContours,
    })
    const typed = new URLSearchParams()
    for (const c of customCities) if (c.id === activeCity.id || comparePaneCities.includes(c.id)) typed.append('typed', packCity(c))
    window.history.replaceState(null, '', `${window.location.pathname}?${query}${typed.size ? `&${typed}` : ''}`)
  }, [
    activeCity.id, basemap, activeDate, activeOverlays, globeView,
    splitOpen, compareGround, compareOver, compareFlow, compareElement, compareMinutes, compareHour, compareWeather, compare3d,
    comparePaneCities, customCities, compareSky, compareContours,
  ])
}
