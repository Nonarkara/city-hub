/** Streets drawn in metres, cut into map tiles the way Overture serves them. */
import { cutLine, type RawStreets } from '../src/lib/street-graph'

export const CENTRE: [number, number] = [2.17, 41.39]
export const N = 2 ** 14, E = 4096
export const X = ((CENTRE[0] + 180) / 360) * N
export const Y = ((1 - Math.asinh(Math.tan((CENTRE[1] * Math.PI) / 180)) / Math.PI) / 2) * N
const UNIT = (40_075_016.686 * Math.cos((CENTRE[1] * Math.PI) / 180)) / N / E

/** Streets given in metres east and south of the centre, cut into tiles with
 *  the 64-unit overlap real ones have. Joints are named by their position. */
export const city = (lines: Array<{ line: Array<[number, number]>; joints?: Array<[number, number]> }>): RawStreets[] =>
  [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): RawStreets => {
    const x = Math.floor(X) + dx, y = Math.floor(Y) + dy
    const unit = ([e, s]: [number, number]) => ({ x: Math.round((X - x) * E + e / UNIT), y: Math.round((Y - y) * E + s / UNIT) })
    const joints = new Map<string, { x: number; y: number }>()
    const streets = lines.flatMap(({ line, joints: own = line }, i) => {
      own.forEach((p) => { const u = unit(p); if (u.x > -64 && u.y > -64 && u.x < E + 64 && u.y < E + 64) joints.set(p.join(), u) })
      const shifted = line.map(unit).map((p) => ({ x: p.x + 64, y: p.y + 64 }))
      return cutLine(shifted, E + 128).map((part) => ({ id: `s${i}`, rail: false, joints: own.map((p) => p.join()), line: part.map((p) => ({ x: p.x - 64, y: p.y - 64 })) }))
    })
    return { x, y, extent: E, streets, joints }
  }))
/** A grid of streets every `step` metres, joined at every crossing. */
export const grid = (step: number) => {
  const at = Array.from({ length: 2 * Math.ceil(1200 / step) + 1 }, (_, i) => (i - Math.ceil(1200 / step)) * step)
  return at.flatMap((v) => [{ line: at.map((u): [number, number] => [u, v]) }, { line: at.map((u): [number, number] => [v, u]) }])
}
