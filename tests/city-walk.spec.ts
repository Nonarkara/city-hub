import { expect, test } from '@playwright/test'
import { boardingPlaces, MAX_MINUTES, measureWalk, STARTS_WITHIN_M, walkable } from '../src/data/city-walk'
import { cutLine } from '../src/lib/street-graph'
import { CENTRE, city, E, grid, N, X, Y } from './street-fixture'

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

test('one bad doorstep does not decide the figure for a city', () => {
  // A plain grid, but the centre itself hangs on a 250 m lane with no way out but its far end.
  const lines = grid(50).map(({ line }) => ({ line: line.filter(([x, y]) => Math.hypot(x, y) > 60) })).filter(({ line }) => line.length > 1)
  const lane = { line: [[0, 0], [10, 125], [0, 250]] as Array<[number, number]> }
  const whole = measureWalk(city(grid(50)), CENTRE, 'r'), alone = measureWalk(city([...lines, lane]), CENTRE, 'r', 0), many = measureWalk(city([...lines, lane]), CENTRE, 'r')
  expect(alone.starts).toBe(1)
  expect(many.drawn).toEqual(alone.reach) // the map shows this walk, so its own figure is kept
  expect(many.starts).toBeGreaterThan(20)
  expect(whole.reach[10] - alone.reach[10]).toBeGreaterThan(20)
  expect(Math.abs(whole.reach[10] - many.reach[10])).toBeLessThan(4)
  for (let t = 1; t <= MAX_MINUTES; t++) expect(many.reachLow[t] <= many.reach[t] && many.reach[t] <= many.reachHigh[t]).toBe(true)
  expect(many.detourRange![0] <= many.detour! && many.detour! <= many.detourRange![1]).toBe(true)
  expect(STARTS_WITHIN_M).toBe(300) // said on the page, in About and in walk.json
})

test('a larger network across a river does not take the start away', () => {
  const block = (from: number, to: number) => { // streets every 100 m, joined where they cross
    const xs = Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + i * 100), ys = Array.from({ length: 21 }, (_, i) => i * 100 - 1000)
    return [...xs.map((x) => ({ line: ys.map((y) => [x, y] as [number, number]) })), ...ys.map((y) => ({ line: xs.map((x) => [x, y] as [number, number]) }))]
  }
  const here = block(-500, 500), across = block(700, 2600)
  const both = measureWalk(city([...here, ...across]), CENTRE, 'r'), alone = measureWalk(city(here), CENTRE, 'r')
  expect(both.reach).toEqual(alone.reach)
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
  const walk = measureWalk(city([{ line: [[0, 0], [-400, 0]] }, { line: [[0, 0], [0, -600], [310, -600], [310, 0], [310, 900], [350, 900], [350, -590]] }]), CENTRE, 'r', 0)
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

test('an imagined link opens the far bank, and never makes any walk longer', () => {
  // Two banks of a river 100 m wide, with one bridge far downstream.
  const bank = (from: number, to: number) => {
    const xs = Array.from({ length: (to - from) / 50 + 1 }, (_, i) => from + i * 50), ys = Array.from({ length: 41 }, (_, i) => i * 50 - 1000)
    return [...xs.map((x) => ({ line: ys.map((y) => [x, y] as [number, number]) })), ...ys.map((y) => ({ line: xs.map((x) => [x, y] as [number, number]) }))]
  }
  const tiles = () => city([...bank(-1000, 100), ...bank(200, 1000), { line: [[100, 1000], [200, 1000]] }])
  const at = (east: number, south: number): [number, number] => [CENTRE[0] + east / (111_320 * Math.cos((CENTRE[1] * Math.PI) / 180)), CENTRE[1] - south / 111_320]
  const now = measureWalk(tiles(), CENTRE, 'r')
  // Its ends are put 15 m off, half way between two corners: they join the street there.
  const then = measureWalk(tiles(), CENTRE, 'r', STARTS_WITHIN_M, [[at(85, 20), at(215, 20)]])
  expect(then.what!.reach).toEqual(now.reach)
  expect(then.what!.metres[0]).toBeGreaterThan(97)
  expect(then.what!.metres[0]).toBeLessThan(103)
  expect(then.reach[10] - now.reach[10]).toBeGreaterThan(10)
  for (let t = 1; t <= MAX_MINUTES; t++) {
    for (const k of ['reach', 'reachLow', 'reachHigh', 'drawn'] as const) expect(then[k][t]).toBeGreaterThanOrEqual(now[k][t])
    expect(then.reach[t]).toBeLessThanOrEqual(100)
  }
  expect(then.detour!).toBeLessThanOrEqual(now.detour!)
  for (const { properties: p } of then.streets.features) if (p!.was !== undefined) expect(p!.was).toBeGreaterThan(p!.t)
  expect(then.streets.features.some(({ properties: p }) => p!.was === 99)).toBe(true)
  // A link along a street that is already there changes nothing.
  const idle = measureWalk(tiles(), CENTRE, 'r', STARTS_WITHIN_M, [[at(-200, 0), at(-100, 0)]])
  expect(idle.reach.map((v) => v.toFixed(6))).toEqual(now.reach.map((v) => v.toFixed(6)))
  // Ends exactly on corners, all over the grid: rounding must not make a street shorter than nothing.
  for (let k = -9; k < 2; k++) expect(measureWalk(tiles(), CENTRE, 'r', 0, [[at(k * 50, k * 50), at(k * 50 + 100, 50)]]).reach[10]).toBeGreaterThan(0)
  // A path over an empty field leads nowhere: its own sides are not ground reached.
  const cross = city([{ line: [[-900, 0], [0, 0], [900, 0]] }, { line: [[0, -900], [0, 0], [0, 900]] }]), field = measureWalk(cross, CENTRE, 'r', 0, [[at(100, 0), at(0, 100)]])
  expect(field.reach[10] - field.what!.reach[10]).toBeLessThan(0.5)
  // The message says which link found no street: only that one is dropped.
  expect(() => measureWalk(tiles(), CENTRE, 'r', STARTS_WITHIN_M, [[at(0, 0), at(50, 50)], [at(0, 0), at(3000, 3000)]])).toThrow('no street there: 1')
})
