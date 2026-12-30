/**
 * A map pane as a PNG a reader can paste: the drawing, its legend, a scale
 * bar, and the source line. The on-screen scale is hidden on a form lens
 * because the square is 2 km; the export still draws a bar from the map scale.
 */
import type { Map as MapLibreMap } from 'maplibre-gl'
import { metresPerPixel } from './linked-camera'

export interface PngLegendItem { ink: string; label: string }

export interface PanePngSpec {
  title: string
  legend: PngLegendItem[]
  credit: string
  paper: boolean
}

const PAD = 16

function scaleMetres(map: MapLibreMap): { m: number; px: number } {
  const lat = map.getCenter().lat
  const mpp = metresPerPixel(lat, map.getZoom())
  const target = 90 * mpp
  const nice = [50, 100, 200, 250, 500, 1000, 2000].find((n) => n >= target) ?? 2000
  return { m: nice, px: nice / mpp }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const parts = /[\u0E00-\u0E7F\u4E00-\u9FFF]/.test(text) ? [...text] : text.split(/\s+/).filter(Boolean)
  const joiner = /[\u0E00-\u0E7F\u4E00-\u9FFF]/.test(text) ? '' : ' '
  const lines: string[] = []
  let line = ''
  for (const part of parts) {
    const next = line ? `${line}${joiner}${part}` : part
    if (ctx.measureText(next).width <= max) line = next
    else {
      if (line) lines.push(line)
      line = part
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

export async function panePng(map: MapLibreMap, spec: PanePngSpec): Promise<Blob> {
  map.triggerRepaint()
  await new Promise<void>((ok) => map.once('idle', () => ok()))
  const src = map.getCanvas()
  const dpr = src.width / Math.max(1, src.clientWidth)
  const w = src.width
  const h = src.height
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const ink = spec.paper ? '#04060b' : '#f7f5ef'
  const quiet = spec.paper ? '#4a4943' : 'rgba(247,245,239,0.72)'
  const max = w - 2 * PAD * dpr

  ctx.font = `${Math.round(12 * dpr)}px "Source Sans 3", sans-serif`
  const titleH = 20
  ctx.font = `${Math.round(11 * dpr)}px "Source Sans 3", sans-serif`
  const legendRows: PngLegendItem[][] = [[]]
  let rowW = 0
  for (const item of spec.legend) {
    const itemW = 14 * dpr + ctx.measureText(item.label).width + 16 * dpr
    if (rowW && rowW + itemW > max) { legendRows.push([]); rowW = 0 }
    legendRows[legendRows.length - 1].push(item)
    rowW += itemW
  }
  const legendH = spec.legend.length ? legendRows.length * 16 : 0
  ctx.font = `${Math.round(10 * dpr)}px "Source Sans 3", sans-serif`
  const creditLines = wrap(ctx, spec.credit, max)
  const foot = titleH + legendH + 22 + creditLines.length * 13 + 12

  canvas.width = w
  canvas.height = h + Math.round(foot * dpr)
  ctx.fillStyle = spec.paper ? '#f5f5f0' : '#04060b'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(src, 0, 0)
  ctx.fillStyle = spec.paper ? '#f5f5f0' : '#101010'
  ctx.fillRect(0, h, w, canvas.height - h)

  let y = h + 16 * dpr
  ctx.font = `${Math.round(12 * dpr)}px "Source Sans 3", sans-serif`
  ctx.fillStyle = ink
  ctx.fillText(spec.title, PAD * dpr, y)
  y += 16 * dpr

  ctx.font = `${Math.round(11 * dpr)}px "Source Sans 3", sans-serif`
  for (const row of legendRows) {
    let x = PAD * dpr
    for (const item of row) {
      ctx.fillStyle = item.ink
      ctx.fillRect(x, y - 9 * dpr, 10 * dpr, 10 * dpr)
      ctx.fillStyle = quiet
      ctx.fillText(item.label, x + 14 * dpr, y)
      x += 14 * dpr + ctx.measureText(item.label).width + 16 * dpr
    }
    y += 16 * dpr
  }

  const bar = scaleMetres(map)
  ctx.strokeStyle = ink
  ctx.lineWidth = 2 * dpr
  ctx.beginPath()
  ctx.moveTo(PAD * dpr, y)
  ctx.lineTo(PAD * dpr + bar.px * dpr, y)
  ctx.stroke()
  ctx.fillStyle = ink
  ctx.font = `${Math.round(10 * dpr)}px "JetBrains Mono", monospace`
  ctx.fillText(bar.m >= 1000 ? `${bar.m / 1000} km` : `${bar.m} m`, PAD * dpr + bar.px * dpr + 8 * dpr, y + 3 * dpr)
  y += 16 * dpr

  ctx.fillStyle = quiet
  ctx.font = `${Math.round(10 * dpr)}px "Source Sans 3", sans-serif`
  for (const line of creditLines) {
    ctx.fillText(line, PAD * dpr, y)
    y += 13 * dpr
  }

  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('PNG failed'))), 'image/png'))
}
