import { expect, test } from '@playwright/test'
import { boardingPlaces, cutLine, MAX_MINUTES, measureWalk, walkable, type RawStreets } from '../src/data/city-walk'

const CENTRE: [number, number] = [2.17, 41.39]
const N = 2 ** 14, E = 4096
const X = ((CENTRE[0] + 180) / 360) * N
const Y = ((1 - Math.asinh(Math.tan((CENTRE[1] * Math.PI) / 180)) / Math.PI) / 2) * N
const UNIT = (40_075_016.686 * Math.cos((CENTRE[1] * Math.PI) / 180)) / N / E

/** Streets given in metres east and south of the centre, cut into tiles with
 *  the 64-unit overlap real ones have. Joints are named by their position. */
const city = (lines: Array<{ line: Array<[number, number]>; joints?: Array<[number, number]> }>): RawStreets[] =>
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
const grid = (step: number) => {
  const at = Array.from({ length: 2 * Math.ceil(1200 / step) + 1 }, (_, i) => (i - Math.ceil(1200 / step)) * step)
  return at.flatMap((v) => [{ line: at.map((u): [number, number] => [u, v]) }, { line: at.map((u): [number, number] => [v, u]) }])
}

test('on a plain grid the walk is the known one: two thirds of the circle, a quarter further than straight', () => {
  const walk = measureWalk(city(grid(50)), CENTRE, 'r')
  // A diamond in its circle is 2/pi = 64%. The last steps off the street add a little.
  expect(walk.reach[10]).toBeGreaterThan(62)
  expect(walk.reach[10]).toBeLessThan(70)
  expect(walk.detour!).toBeGreaterThan(1.2)
  expect(walk.detour!).toBeLessThan(1.36)
})

test('nothing is reached faster than the straight line, and the share never passes 100%', () => {
  const walk = measureWalk(city(grid(50)), CENTRE, 'r')
  for (const f of walk.streets.features) for (const line of (f.geometry as GeoJSON.MultiLineString).coordinates) {
    if (f.properties!.t === undefined) continue
    const [lng, lat] = line[0]
    const m = Math.hypot((lng - walk.start[0]) * 111_320 * Math.cos((CENTRE[1] * Math.PI) / 180), (lat - walk.start[1]) * 111_320)
    expect(f.properties!.t * 80 + 25).toBeGreaterThan(m) // a quarter of a minute is 20 m
  }
  expect(Math.max(...walk.reach)).toBeLessThanOrEqual(100)
  expect(walk.reach).toHaveLength(MAX_MINUTES + 1)
})

test('streets that cross without a joint do not connect: a bridge is not a corner', () => {
  const flat = measureWalk(city([{ line: [[-900, 0], [0, 0], [900, 0]] }, { line: [[300, -900], [300, 900]], joints: [[300, -900], [300, 900]] }]), CENTRE, 'r')
  const joined = measureWalk(city([{ line: [[-900, 0], [0, 0], [900, 0]], joints: [[-900, 0], [0, 0], [300, 0], [900, 0]] }, { line: [[300, -900], [300, 900]], joints: [[300, -900], [300, 0], [300, 900]] }]), CENTRE, 'r')
  const unreached = (w: typeof flat) => w.streets.features.some((f) => f.properties!.t === undefined)
  expect(unreached(flat)).toBe(true)
  expect(joined.reach[10]).toBeGreaterThan(flat.reach[10] * 1.3)
})

test('one long street keeps its length across the edge of a map tile', () => {
  // 2 km through the centre: certain to cross at least one tile edge.
  const walk = measureWalk(city([{ line: [[-1000, 7], [0, 7], [1000, 7]] }, { line: [[7, -1000], [7, 7], [7, 1000]], joints: [[7, -1000], [7, 7], [7, 1000]] }, { line: [[0, 7], [7, 7]] }]), CENTRE, 'r')
  const times = walk.streets.features.map((f) => f.properties!.t as number | undefined).filter((t) => t !== undefined)
  expect(Math.max(...times)).toBeGreaterThan(11.5)
  expect(walk.detour!).toBeCloseTo(1, 1)
})

test('a street stays whole when its cut lands a hair off the tile edge', () => {
  // From a centre 800 units inside a tile, west over its edge at x = 0.
  const x = Math.floor(X), y = Math.floor(Y), a = { x: 800, y: Math.round((Y - y) * E) }
  const centre: [number, number] = [((x + a.x / E) / N) * 360 - 180, CENTRE[1]]
  let hairs = 0
  for (let k = 0; k < 300; k++) {
    const b = { x: -701 - k, y: a.y + 90 }
    const end = cutLine([a, b], E)[0][1].x
    if (end <= 0 || end > 1e-6) continue // exactly on the edge: nothing to prove
    hairs++
    const half = (dx: number): RawStreets => {
      const [p, q] = [a, b].map((o) => ({ x: o.x - dx * E, y: o.y }))
      return { x: x + dx, y, extent: E, joints: new Map([['a', p], ['b', q]]), streets: [{ id: 's', rail: false, joints: ['a', 'b'], line: [p, q] }] }
    }
    const walk = measureWalk([half(0), half(-1)], centre, 'r')
    expect(walk.streets.features.every((f) => f.properties!.t !== undefined), `b.x ${b.x}`).toBe(true)
  }
  expect(hairs).toBeGreaterThan(0)
})

test('a long way round counts in the detour, even past the last minute', () => {
  // Straight up to 960 m west; the east side is only reached over a 1.2 km loop.
  const walk = measureWalk(city([{ line: [[0, 0], [-400, 0]] }, { line: [[0, 0], [0, -600], [310, -600], [310, 0], [310, 900], [350, 900], [350, -590]] }]), CENTRE, 'r')
  expect(walk.detour!).toBeGreaterThan(2)
})

test('the bays of one bus station are one place to board, and the station is the one kept', () => {
  const stop = (east: number, big = false): GeoJSON.Feature<GeoJSON.Point> => ({ type: 'Feature', properties: { big }, geometry: { type: 'Point', coordinates: [east / 111_320, 0] } })
  expect(boardingPlaces([stop(0), stop(12), stop(24, true), stop(200)]).map((f) => Math.round(f.geometry.coordinates[0] * 111_320))).toEqual([24, 200])
})

test('one-way for cars is not one-way for people; closed to walkers is closed', () => {
  const rules = (...r: object[]) => walkable({ subtype: 'road', class: 'residential', access_restrictions: JSON.stringify(r) })
  expect(walkable({ subtype: 'road', class: 'residential' })).toBe(true)
  expect(walkable({ subtype: 'road', class: 'motorway' })).toBe(false)
  expect(walkable({ subtype: 'water' })).toBe(false)
  expect(rules({ access_type: 'denied', when: { heading: 'backward' } })).toBe(true)
  expect(rules({ access_type: 'denied', when: { mode: ['motor_vehicle'] } })).toBe(true)
  expect(rules({ access_type: 'denied', when: { mode: ['foot'] } })).toBe(false)
  expect(rules({ access_type: 'denied' })).toBe(false)
  expect(rules({ access_type: 'denied' }, { access_type: 'allowed', when: { mode: ['foot', 'bicycle'] } })).toBe(true)
})
