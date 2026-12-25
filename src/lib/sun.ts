/**
 * Where the sun stands. Low-precision solar coordinates from the Astronomical
 * Almanac, good to about a hundredth of a degree this century: far finer than
 * the building heights the shadows are drawn from.
 */
import type { LightSpecification, SkySpecification } from 'maplibre-gl'

/** Degrees. Azimuth runs clockwise from north; altitude is below zero at night. */
export interface Sun { azimuth: number; altitude: number }

const RAD = Math.PI / 180

export function sunAt(when: Date, [lng, lat]: [number, number]): Sun {
  const d = when.getTime() / 86_400_000 - 10_957.5 // days since noon, 1 Jan 2000 UTC
  const g = (357.529 + 0.98560028 * d) * RAD
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const e = (23.439 - 0.00000036 * d) * RAD
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const h = (280.46062 + 360.98564737 * d + lng) * RAD - ra // how far past due south
  const alt = Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(h))
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(lat * RAD) - Math.tan(dec) * Math.cos(lat * RAD))
  return { azimuth: (((az / RAD + 180) % 360) + 360) % 360, altitude: alt / RAD }
}

/** Today at `hour` on that city's own clock. */
export function atLocalHour(timeZone: string, hour: number, today = new Date()): Date {
  const clock = (t: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map((x) => [x.type, Number(x.value)]))
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  }
  const wanted = Math.floor(clock(today) / 86_400_000) * 86_400_000 + hour * 3_600_000
  return new Date(wanted - (clock(new Date(wanted)) - wanted))
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export const compass = (azimuth: number) => POINTS[Math.round(azimuth / 45) % 8]

/** Buildings lit from where the sun is; after dark, evenly, so they can be read. */
export function daylight({ azimuth, altitude }: Sun): { light: LightSpecification; sky: SkySpecification } {
  const blend = { 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.6 }
  if (altitude <= 0) return {
    light: { anchor: 'viewport', position: [1.15, 210, 30], color: '#dfe8f5', intensity: 0.35 },
    sky: { 'sky-color': '#0a1830', 'horizon-color': '#16324f', 'fog-color': '#05070d', ...blend },
  }
  const low = altitude < 12
  return {
    // Never quite level: roofs would go black at the hour people look at most.
    light: { anchor: 'map', position: [1.3, azimuth, Math.min(72, 90 - altitude)], color: low ? '#ffd9a8' : '#fff8ea', intensity: 0.5 },
    sky: low
      ? { 'sky-color': '#35506e', 'horizon-color': '#d9a066', 'fog-color': '#6b5a4a', ...blend }
      : { 'sky-color': '#4f7ea6', 'horizon-color': '#c3d3dc', 'fog-color': '#9fb1bb', ...blend },
  }
}
