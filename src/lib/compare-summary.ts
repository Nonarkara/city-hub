/**
 * Pure empirical comparative summary & copy-ready brief builder for SplitCompare.
 *
 * Honesty laws:
 * - Never fabricates missing values or turns absent readings into zero.
 * - Explicitly names model limits (space syntax = network model, not counts;
 *   shade = buildings with known heights only; Lynch = OSM stand-ins).
 * - Uses plain, direct prose with real measured numbers only.
 */
import type { CityConfig } from '../config/cities'
import type { FormBuildings, FormGreen } from '../data/city-form'
import { SHADE_HOURS, type CityShade } from '../data/city-shade'
import type { CitySyntax } from '../data/city-syntax'
import type { CityWalk } from '../data/city-walk'
import type { WholeImage } from '../data/whole-image'
import type { CityImage } from '../data/city-image'
import { sideOf } from '../data/city-form'
import type { Ground, Structure } from '../lib/form-layers'

export interface SummaryPaneData {
  buildings?: FormBuildings | null
  green?: FormGreen | null
  walk?: CityWalk | null
  shade?: CityShade | null
  syntax?: CitySyntax | null
  whole?: WholeImage | null
  image?: CityImage | null
}

export interface SummaryLiveLite {
  aqi?: { usAqi?: number | null } | null
}

export interface CompareSummaryInput {
  cities: CityConfig[]
  paneDataByCity: Record<string, SummaryPaneData>
  liveByCity: Record<string, SummaryLiveLite>
  ground: Ground | null
  over: Structure | null
  cityElement: string | null
  minutes: number
  hour: number
  shareUrl?: string
}

export interface CompareSummary {
  stackLabel: string
  headline: string
  progress?: string
  groundSummary?: { label: string; rows: Array<{ id: string; code: string; value: string }> }
  copyText: string
}

const GROUND_NAMES: Record<Ground, string> = {
  figure: 'FIGURE-GROUND',
  green: 'GREEN COVER',
  shade: 'SUN & SHADE',
}

const OVER_NAMES: Record<Structure, string> = {
  image: 'CITY IMAGE',
  syntax: 'SYNTAX',
  move: 'MOVEMENT',
}

/** The square the ground is measured in; null where the places on screen do not share one. */
export function sharedSquare(cities: CityConfig[], over: Structure | null): string | null {
  const sizes = new Set(cities.map((c) => (over ? 2000 : sideOf(c))))
  if (sizes.size > 1) return null
  return [...sizes].some((s) => s !== 2000) ? `${[...sizes][0]} × ${[...sizes][0]} m` : '2 × 2 km'
}

const fmtPct = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)}%`

function spreadText<T>(
  items: Array<{ city: CityConfig; value: number; raw?: T }>,
  fmt: (v: number) => string,
): { low: { city: CityConfig; value: number }; high: { city: CityConfig; value: number }; text: string } | null {
  if (items.length < 2) return null
  const sorted = [...items].sort((a, b) => a.value - b.value)
  const low = sorted[0]
  const high = sorted[sorted.length - 1]
  return {
    low,
    high,
    text: `${high.city.name} ${fmt(high.value)} highest, ${low.city.name} ${fmt(low.value)} lowest`,
  }
}

export function buildCompareSummary(input: CompareSummaryInput): CompareSummary {
  const { cities, paneDataByCity, liveByCity, ground, over, cityElement, minutes, hour, shareUrl } = input
  const gName = ground ? GROUND_NAMES[ground] : 'SATELLITE'
  const stackLabel = over ? `${gName} + ${OVER_NAMES[over]}` : gName
  const total = cities.length
  const square = sharedSquare(cities, over)

  let headline = 'Select two or more cities to compare measured urban form.'
  let progress: string | undefined
  let caveat = 'Mixed-year reference profiles where noted; feeds show fetch age.'
  const detailLines: string[] = []

  // When both a Ground and an On top layer are active, surface one compact ground row.
  let groundSummary: CompareSummary['groundSummary']
  if (ground && over) {
    if (ground === 'figure') {
      groundSummary = {
        label: 'Built footprint (2 × 2 km)',
        rows: cities.map((c) => {
          const b = paneDataByCity[c.id]?.buildings
          return { id: c.id, code: c.hudClockLabel, value: b ? fmtPct(b.builtPct) : '—' }
        }),
      }
    } else if (ground === 'green') {
      groundSummary = {
        label: 'Green cover (ESA 10 m)',
        rows: cities.map((c) => {
          const g = paneDataByCity[c.id]?.green
          return { id: c.id, code: c.hudClockLabel, value: g ? fmtPct(g.greenPct) : '—' }
        }),
      }
    } else if (ground === 'shade') {
      const idx = Math.max(0, SHADE_HOURS.indexOf(hour))
      groundSummary = {
        label: `Shade at ${hour}:00 local`,
        rows: cities.map((c) => {
          const sh = paneDataByCity[c.id]?.shade
          const v = sh && sh.known >= 0.5 ? sh.day[idx]?.pct : null
          return { id: c.id, code: c.hudClockLabel, value: v != null ? fmtPct(v) : '—' }
        }),
      }
    }
  }

  if (over === 'syntax') {
    const ready = cities.flatMap((c) => {
      const s = paneDataByCity[c.id]?.syntax
      return s ? [{ city: c, value: s.top10, s }] : []
    })
    if (ready.length < total) progress = `${ready.length}/${total} MEASURED`
    caveat = 'Space syntax: angular segment model (800 m radius, Overture/OSM), not a count of people.'
    const sp = spreadText(ready, (v) => `${Math.round(v)}%`)
    if (sp) {
      headline = `Modelled walking on the busiest tenth of streets: ${sp.text}.`
    } else if (ready.length === 1) {
      headline = `${ready[0].city.name}: busiest tenth carries ${Math.round(ready[0].value)}% of modelled walking.`
    } else {
      headline = 'Measuring street networks for angular space syntax…'
    }
    for (const r of ready) {
      detailLines.push(`- ${r.city.name}: top 10% carries ${Math.round(r.s.top10)}%, avg turning ${r.s.turns.toFixed(1)} right angles`)
    }
  } else if (over === 'move') {
    const ready = cities.flatMap((c) => {
      const w = paneDataByCity[c.id]?.walk
      if (!w) return []
      const pct = w.reach[minutes]
      return typeof pct === 'number' && Number.isFinite(pct) ? [{ city: c, value: pct, w }] : []
    })
    if (ready.length < total) progress = `${ready.length}/${total} MEASURED`
    caveat = 'Walking reach assumes flat ground at 4.8 km/h over Overture/OSM streets; excludes hills and signal waits.'
    const sp = spreadText(ready, (v) => `${Math.round(v)}%`)
    if (sp) {
      // Two cities whose ranges overlap are not told apart by this measure, so
      // "highest" and "lowest" are only said of a city clear of all the others.
      const clear = (a: string, above: boolean) => ready.every(({ city, w }) => {
        const mine = ready.find((r) => r.city.id === a)!.w
        return city.id === a || (above ? w.reachHigh?.[minutes] < mine.reachLow?.[minutes] : w.reachLow?.[minutes] > mine.reachHigh?.[minutes])
      })
      const top = clear(sp.high.city.id, true), bottom = clear(sp.low.city.id, false), from = Math.round(sp.low.value), to = Math.round(sp.high.value)
      headline = top && bottom ? `Reach in ${minutes} min on foot, share of the open circle: ${sp.text}.`
        : top ? `Reach in ${minutes} min on foot, share of the open circle: ${sp.high.city.name} ${to}% highest, clear of all the others. The lowest reading is ${from}%, but its range overlaps another city’s.`
          : bottom ? `Reach in ${minutes} min on foot, share of the open circle: ${sp.low.city.name} ${from}% lowest, clear of all the others. The highest reading is ${to}%, but its range overlaps another city’s.`
            : `Reach in ${minutes} min on foot is ${from} to ${to}% of the open circle. No city is clear of all the others, so none is called highest or lowest.`
    } else if (ready.length === 1) {
      headline = `${ready[0].city.name} reaches ${Math.round(ready[0].value)}% of the open circle in ${minutes} min.`
    } else {
      headline = 'Reading street networks for walking reach…'
    }
    for (const r of ready) {
      const det = r.w.detour != null ? `, detour ×${r.w.detour.toFixed(2)}` : ''
      const range = r.w.reachLow ? ` (${Math.round(r.w.reachLow[minutes])}–${Math.round(r.w.reachHigh[minutes])}% for the middle half of ${r.w.starts} starts)` : ''
      detailLines.push(`- ${r.city.name}: ${Math.round(r.value)}%${range} in ${minutes} min${det}`)
    }
  } else if (over === 'image') {
    caveat = 'OpenStreetMap stand-ins for Kevin Lynch (1960) elements, not residents’ mental maps.'
    if (cityElement === 'all') {
      const ready = cities.flatMap((c) => {
        const w = paneDataByCity[c.id]?.whole
        return w ? [{ city: c, value: w.amount.paths, w }] : []
      })
      if (ready.length < total) progress = `${ready.length}/${total} LOADED`
      const sp = spreadText(ready, (v) => `${Math.round(v)} km`)
      if (sp) headline = `Mapped main paths in each 4 × 4 km square: ${sp.text}.`
      else if (ready.length === 1) headline = `${ready[0].city.name}: ${Math.round(ready[0].value)} km of named paths mapped.`
      else headline = 'Reading mapped Lynch elements…'
      for (const r of ready) {
        detailLines.push(`- ${r.city.name}: ${Math.round(r.w.amount.paths)} km paths, ${Math.round(r.w.amount.edges)} km edges, ${r.w.amount.nodes} nodes, ${r.w.amount.landmarks} landmarks`)
      }
    } else {
      const ready = cities.flatMap((c) => {
        const img = paneDataByCity[c.id]?.image
        return img ? [{ city: c, value: img.edgeSummary.barrier + img.edgeSummary.seam + img.edgeSummary.partial, img }] : []
      })
      if (ready.length < total) progress = `${ready.length}/${total} LOADED`
      headline = ready.length
        ? `Detailed OSM structure loaded for ${ready.length}/${total} visible ${total === 1 ? 'city' : 'cities'}.`
        : 'Reading detailed OpenStreetMap structure…'
      for (const r of ready) {
        detailLines.push(`- ${r.city.name}: ${r.img.pathSummary.detached} main streets meeting no other main street, ${r.img.edgeSummary.barrier} barrier edges, ${r.img.nodeSummary.shapeless} shapeless nodes${r.img.truncated || r.img.edgeTruncated || r.img.crossingsTruncated ? ' (incomplete: the map query hit its limit)' : ''}`)
      }
    }
  } else if (ground === 'shade') {
    const idx = Math.max(0, SHADE_HOURS.indexOf(hour))
    const ready = cities.flatMap((c) => {
      const sh = paneDataByCity[c.id]?.shade
      const v = sh && sh.known >= 0.5 ? sh.day[idx]?.pct : null
      return typeof v === 'number' && Number.isFinite(v) ? [{ city: c, value: v, known: sh!.known }] : []
    })
    const pending = cities.filter((c) => paneDataByCity[c.id]?.shade === undefined).length
    if (pending > 0) progress = `${total - pending}/${total} READ`
    caveat = 'Buildings only; some heights estimated, unknown ones assumed 4.5 m. Trees cast none.'
    const sp = spreadText(ready, fmtPct)
    const uneven = ready.length > 1 && Math.max(...ready.map((r) => r.known)) - Math.min(...ready.map((r) => r.known)) > 0.15
    if (uneven) headline = `Shade at ${hour}:00 is not ranked: the cities know very different shares of building heights.`
    else if (sp) headline = `Open ground in shade at ${hour}:00 local: ${sp.text}.`
    else if (ready.length === 1) headline = `${ready[0].city.name}: ${fmtPct(ready[0].value)} of open ground shaded at ${hour}:00 local.`
    else headline = 'Computing building shadows from known heights…'
    for (const r of ready) detailLines.push(`- ${r.city.name}: ${fmtPct(r.value)} shaded at ${hour}:00 (heights known for ${Math.round(r.known * 100)}% of buildings)`)
  } else if (ground === 'figure') {
    const ready = cities.flatMap((c) => {
      const b = paneDataByCity[c.id]?.buildings
      return b ? [{ city: c, value: b.builtPct, b }] : []
    })
    if (ready.length < total) progress = `${ready.length}/${total} LOADED`
    caveat = `Overture Maps + OSM footprints inside ${square ? `a ${square} square` : 'squares of different sizes'}.`
    const sp = spreadText(ready, fmtPct)
    if (sp) headline = `Built ground: ${sp.text}.`
    else if (ready.length === 1) headline = `${ready[0].city.name}: ${fmtPct(ready[0].value)} built footprint coverage.`
    else headline = 'Reading building outlines…'
    for (const r of ready) detailLines.push(`- ${r.city.name}: ${fmtPct(r.value)} built (${r.b.count.toLocaleString('en')} buildings)`)
  } else if (ground === 'green') {
    const ready = cities.flatMap((c) => {
      const g = paneDataByCity[c.id]?.green
      return g ? [{ city: c, value: g.greenPct, g }] : []
    })
    if (ready.length < total) progress = `${ready.length}/${total} LOADED`
    caveat = 'ESA WorldCover 2021 (10 m satellite); measures canopy/cover, not public gate access.'
    const sp = spreadText(ready, fmtPct)
    if (sp) headline = `Satellite green cover: ${sp.text}.`
    else if (ready.length === 1) headline = `${ready[0].city.name}: ${fmtPct(ready[0].value)} green cover.`
    else headline = 'Reading ESA WorldCover tiles…'
    for (const r of ready) detailLines.push(`- ${r.city.name}: ${fmtPct(r.value)} green (${fmtPct(r.g.treePct)} trees)`)
  } else {
    const aqiItems = cities.flatMap((c) => {
      const v = liveByCity[c.id]?.aqi?.usAqi
      return typeof v === 'number' && Number.isFinite(v) ? [{ city: c, value: v }] : []
    })
    const aqiSp = spreadText(aqiItems, (v) => `${Math.round(v)} AQI`)
    // Green per person is typed in with no source, so it never leads.
    if (aqiSp) headline = `Air now: ${aqiSp.text}.`
    else headline = 'Press Measure to compare building, green, walking and street figures.'
    for (const c of cities) {
      const g = c.demographics?.greenSpaceM2PerPerson
      const aqi = liveByCity[c.id]?.aqi?.usAqi
      detailLines.push(`- ${c.name}: ${g != null ? `${g < 10 ? g.toFixed(1) : Math.round(g)} m²/person` : '—'}, ${aqi != null ? `US AQI ${Math.round(aqi)}` : 'AQI —'}`)
    }
  }

  // A few streets of homes beside a whole centre: the difference may be the size of the square.
  if (ground && !square) headline = 'Not ranked: a dwelling cluster is measured in 500 m, a city in 2 km.'

  const lines = [
    `Dr Non's Cityhub™ — ${stackLabel}`,
    headline,
    ...detailLines,
    `Caveat: ${caveat}`,
  ]
  if (shareUrl) lines.push(`Link: ${shareUrl}`)

  return { stackLabel, headline, progress, groundSummary, copyText: lines.join('\n') }
}
