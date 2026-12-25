/**
 * Small dots walking the ways that space syntax counted. Each one follows a real
 * way through the network, from street to street with the least turning, and every
 * way is as likely to be walked as any other, so they crowd where many ways pass.
 *
 * Nobody counted these people. The line on the map says so.
 */
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { CitySyntax } from './space-syntax'

/** Pixels a second at any scale, so it stays a walk when the map comes closer. */
const PACE = 15
const PER_MAP = 900

export function startTraces(map: MapLibreMap, trips: CitySyntax['trips'], square: { west: number; south: number; east: number; north: number }, paper: boolean): () => void {
  const ways = trips.filter((way) => way.length > 1)
  if (!ways.length) return () => {}
  const canvas = document.createElement('canvas')
  canvas.className = 'flow-traces'
  canvas.setAttribute('aria-hidden', 'true')
  map.getCanvasContainer().append(canvas)
  const ctx = canvas.getContext('2d')!
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const pick = () => ways[Math.floor(Math.random() * ways.length)]
  // Who is out at any moment: a long way takes longer, so it is met more often.
  const long = Math.max(...ways.map((way) => way[way.length - 1][2]))
  const underway = () => { let way = pick(); while (Math.random() * long > way[way.length - 1][2]) way = pick(); return way }
  let w = 0, h = 0, frame = 0, last = performance.now()
  let dots: Array<{ way: typeof ways[number]; d: number; k: number }> = []

  const draw = (dt: number) => {
    const mpp = (40_075_016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
    ctx.clearRect(0, 0, w, h)
    ctx.beginPath()
    for (const dot of dots) {
      dot.d += PACE * mpp * dt
      if (dot.d >= dot.way[dot.way.length - 1][2]) { dot.way = pick(); dot.d = 0; dot.k = 1 }
      while (dot.way[dot.k][2] < dot.d) dot.k++
      const a = dot.way[dot.k - 1], b = dot.way[dot.k], f = b[2] > a[2] ? (dot.d - a[2]) / (b[2] - a[2]) : 0
      const lng = a[0] + (b[0] - a[0]) * f, lat = a[1] + (b[1] - a[1]) * f
      if (lng < square.west || lng > square.east || lat < square.south || lat > square.north) continue
      const p = map.project([lng, lat])
      if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue
      ctx.moveTo(p.x + 1.7, p.y)
      ctx.arc(p.x, p.y, 1.7, 0, 6.29)
    }
    ctx.fillStyle = paper ? '#04060b' : '#ffffff'
    ctx.strokeStyle = paper ? 'rgba(245, 245, 240, 0.9)' : 'rgba(4, 6, 11, 0.75)'
    ctx.lineWidth = 1.4
    ctx.stroke()
    ctx.fill()
  }
  const size = () => {
    const ratio = Math.min(2, devicePixelRatio)
    w = map.getContainer().clientWidth
    h = map.getContainer().clientHeight
    canvas.width = w * ratio
    canvas.height = h * ratio
    ctx.scale(ratio, ratio)
    dots = Array.from({ length: Math.min(PER_MAP, Math.round((w * h) / 260)) }, () => { const way = underway(); return { way, d: Math.random() * way[way.length - 1][2], k: 1 } })
    if (still) draw(0)
  }
  const redraw = () => draw(0)
  const loop = (now: number) => {
    draw(Math.min(0.05, (now - last) / 1000))
    last = now
    frame = requestAnimationFrame(loop)
  }
  size()
  map.on('resize', size)
  if (still) map.on('move', redraw)
  else frame = requestAnimationFrame(loop)
  return () => { cancelAnimationFrame(frame); map.off('resize', size); map.off('move', redraw); canvas.remove() }
}
