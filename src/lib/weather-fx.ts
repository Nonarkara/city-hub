/**
 * Weather over the 3D model (beta). It is an effect, not a reading: particles on
 * a canvas in front of the map, and a grade on the photo, light and sky behind
 * it. "Live" picks the effect from the city's current weather; anything else is
 * a simulation and the line on the map says so.
 */
import type { Map as MapLibreMap, SkySpecification } from 'maplibre-gl'
import type { CityWeather } from '../data/openmeteo'

export const WEATHERS = ['fog', 'rain', 'heavy', 'storm', 'snow'] as const
export type Weather = (typeof WEATHERS)[number]
export type WeatherChoice = Weather | 'live' | 'off'
export const WEATHER_NAME: Record<Weather, string> = { fog: 'fog', rain: 'rain', heavy: 'heavy rain', storm: 'thunderstorm', snow: 'snow' }

/** Undefined where the sky is clear, or merely cloudy: nothing falls. */
export function weatherNow(w: Pick<CityWeather, 'condition'> | null | undefined): Weather | undefined {
  return ({ FOG: 'fog', DRZL: 'rain', RAIN: 'rain', SHWR: 'rain', SNOW: 'snow', TSTM: 'storm' } as Record<string, Weather>)[w?.condition ?? '']
}

const sky = (top: string, horizon: string, fog: string): SkySpecification => ({
  'sky-color': top, 'horizon-color': horizon, 'fog-color': fog, 'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.25,
})
/** The grade: photo saturation and brightness range, light on the buildings, sky. */
export const GRADE: Record<Weather, { saturation: number; min: number; max: number; light: number; sky: SkySpecification; roofs?: string; /** Wet ground is darker and shows more contrast; snow evens it out. */ contrast?: number }> = {
  fog:   { saturation: -0.55, min: 0.18, max: 0.82, light: 0.2, sky: sky('#a9b3ba', '#c2c9cd', '#c2c9cd') },
  rain:  { saturation: -0.35, min: 0, max: 0.72, light: 0.25, sky: sky('#55636f', '#87939b', '#7c888f'), contrast: 0.12 },
  heavy: { saturation: -0.5, min: 0, max: 0.55, light: 0.2, sky: sky('#38444e', '#5f6b73', '#59646b'), contrast: 0.24 },
  storm: { saturation: -0.55, min: 0, max: 0.42, light: 0.2, sky: sky('#1c252e', '#414d57', '#37424b'), contrast: 0.28 },
  snow:  { saturation: -0.92, min: 0.4, max: 0.97, contrast: -0.1, light: 0.3, sky: sky('#97a5b0', '#d5dce0', '#d5dce0'), roofs: '#eef2f5' },
}

/** Drops per 1,000 square pixels, fall in px/s, and the veil in front of it all. */
const FALL: Record<Weather, { density: number; speed: number; wind: number; veil: string }> = {
  fog:   { density: 0, speed: 0, wind: 14, veil: 'rgba(205, 212, 217, 0.1)' },
  rain:  { density: 0.95, speed: 900, wind: 90, veil: 'rgba(150, 165, 176, 0.12)' },
  heavy: { density: 2.4, speed: 1250, wind: 170, veil: 'rgba(130, 146, 158, 0.16)' },
  storm: { density: 2.6, speed: 1400, wind: 420, veil: 'rgba(90, 104, 116, 0.18)' },
  snow:  { density: 2.6, speed: 70, wind: 26, veil: 'rgba(230, 236, 240, 0.08)' },
}

/** Rain, snow or fog in front of one map until the returned function is called. */
export function startWeather(map: MapLibreMap, kind: Weather): () => void {
  const canvas = document.createElement('canvas')
  canvas.className = 'weather-fx'
  canvas.dataset.weather = kind
  canvas.setAttribute('aria-hidden', 'true')
  map.getCanvasContainer().append(canvas)
  const ctx = canvas.getContext('2d')!
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const { density, speed, wind, veil } = FALL[kind]
  // depth 0 is far: small, slow, faint. 1 is close to the lens.
  let drops: Array<{ x: number; y: number; depth: number; sway: number }> = []
  let w = 0, h = 0, frame = 0, last = performance.now(), bearing = map.getBearing(), paused = document.hidden
  /** Where drops land: a ring that opens and is gone in a third of a second. */
  let splashes: Array<{ x: number; y: number; age: number }> = []
  let bolt: Array<[number, number]> = [], struck = -1e9, next = last + 2500

  const size = () => {
    w = canvas.width = map.getContainer().clientWidth
    h = canvas.height = map.getContainer().clientHeight
    const n = kind === 'fog' ? 9 : Math.min(1800, Math.round((w * h * density) / 1000))
    drops = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, depth: Math.random() ** 1.6, sway: Math.random() * 6.28 }))
    splashes = Array.from({ length: density && kind !== 'snow' ? Math.min(260, Math.round((w * h * density) / 5000)) : 0 }, () => ({ x: Math.random() * w, y: Math.random() * h, age: Math.random() }))
    if (still) draw(0, last)
  }

  const draw = (dt: number, now: number) => {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = veil
    ctx.fillRect(0, 0, w, h)
    // Turning the map turns the air with it, near drops more than far ones.
    const turn = ((map.getBearing() - bearing + 540) % 360) - 180
    bearing = map.getBearing()
    if (kind === 'fog') {
      const r = Math.max(w, h) * 0.45
      for (const d of drops) {
        d.x += (wind * (0.4 + d.depth) - turn * 8) * dt - turn * 4
        if (d.x > w + r) d.x = -r
        else if (d.x < -r) d.x = w + r
        const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, r)
        g.addColorStop(0, 'rgba(218, 224, 228, 0.17)'); g.addColorStop(1, 'rgba(218, 224, 228, 0)')
        ctx.fillStyle = g
        ctx.fillRect(d.x - r, d.y - r, 2 * r, 2 * r)
      }
      return
    }
    // Wind comes in gusts: two slow waves that never line up the same way twice.
    const gust = 1 + 0.45 * Math.sin(now / 2300) + 0.3 * Math.sin(now / 910)
    if (splashes.length) {
      ctx.beginPath()
      for (const s of splashes) {
        s.age += dt * 3
        if (s.age > 1) { s.age %= 1; s.x = Math.random() * w; s.y = Math.random() * h }
        const r = 1 + s.age * 5
        ctx.moveTo(s.x + r, s.y); ctx.ellipse(s.x, s.y, r, r * 0.45, 0, 0, 6.29)
      }
      ctx.strokeStyle = 'rgba(224, 234, 241, 0.3)'; ctx.lineWidth = 0.8; ctx.stroke()
    }
    // Three strokes for the whole sky, one per distance, not one per drop.
    for (const band of [0, 1, 2]) {
      ctx.beginPath()
      for (const d of drops) {
        if (Math.min(2, Math.floor(d.depth * 3)) !== band) continue
        const near = 0.45 + d.depth
        const vy = speed * near, vx = (kind === 'snow' ? wind * gust + Math.sin(now / 900 + d.sway) * 26 : wind * gust) * near
        d.x += vx * dt - turn * 6 * near
        d.y += vy * dt
        if (d.y > h) { d.y -= h + 30; d.x = Math.random() * w }
        d.x = ((d.x % w) + w) % w
        if (kind === 'snow') { const r = 0.9 + d.depth * 2.6; ctx.moveTo(d.x + r, d.y); ctx.arc(d.x, d.y, r, 0, 6.29) }
        else { ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - vx * 0.016, d.y - vy * 0.016) }
      }
      if (kind === 'snow') { ctx.fillStyle = `rgba(255, 255, 255, ${0.55 + band * 0.18})`; ctx.fill() }
      else { ctx.strokeStyle = `rgba(214, 226, 235, ${0.34 + band * 0.17})`; ctx.lineWidth = 0.8 + band * 0.45; ctx.stroke() }
    }
    if (kind !== 'storm' || still) return
    // One soft flash every 6 to 12 seconds: far under the three a second that
    // can trigger a seizure, and none at all when reduced motion is asked for.
    if (now > next) {
      struck = now; next = now + 6000 + Math.random() * 6000
      let x = w * (0.15 + Math.random() * 0.7)
      bolt = Array.from({ length: 9 }, (_, i) => [x += i ? (Math.random() - 0.5) * w * 0.09 : 0, (i / 8) * h * 0.42])
    }
    const age = (now - struck) / 420
    if (age < 1) {
      ctx.fillStyle = `rgba(222, 232, 244, ${0.28 * (1 - age)})`
      ctx.fillRect(0, 0, w, h)
      ctx.beginPath()
      bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.strokeStyle = `rgba(247, 250, 255, ${1 - age})`; ctx.lineWidth = 2; ctx.stroke()
    }
  }
  const loop = (now: number) => {
    if (paused) { frame = 0; return }
    // A hidden tab stops the clock: do not catch up in one jump.
    draw(Math.min(0.05, (now - last) / 1000), now)
    last = now
    frame = requestAnimationFrame(loop)
  }
  const onVisibility = () => {
    paused = document.hidden
    if (paused) {
      if (frame) { cancelAnimationFrame(frame); frame = 0 }
    } else if (!still && !frame) {
      last = performance.now()
      frame = requestAnimationFrame(loop)
    }
  }
  size()
  map.on('resize', size)
  document.addEventListener('visibilitychange', onVisibility)
  if (!still && !paused) frame = requestAnimationFrame(loop)
  return () => {
    if (frame) cancelAnimationFrame(frame)
    map.off('resize', size)
    document.removeEventListener('visibilitychange', onVisibility)
    canvas.remove()
  }
}
