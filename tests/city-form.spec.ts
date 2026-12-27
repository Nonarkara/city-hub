import { expect, test } from '@playwright/test'
import { clipRing, coverUrls, FORM_WINDOW_M, measureBuildings, measureCover, squareAround, type RawShape, type RawTile } from '../src/data/city-form'

const CENTRE: [number, number] = [2.17, 41.39]
const N = 2 ** 14, E = 4096
const X = ((CENTRE[0] + 180) / 360) * N
const Y = ((1 - Math.asinh(Math.tan((CENTRE[1] * Math.PI) / 180)) / Math.PI) / 2) * N
const UNIT = (40_075_016.686 * Math.cos((CENTRE[1] * Math.PI) / 180)) / N / E

/** A square building, metres east and south of the centre, in every tile that touches it. */
const place = (list: Array<{ id: string; east: number; south: number; side: number; props?: object; part?: boolean }>): RawTile[] =>
  [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): RawTile => {
    const x = Math.floor(X) + dx, y = Math.floor(Y) + dy
    const shapes = list.map(({ id, east, south, side, props, part }): RawShape => {
      const left = (X - x) * E + east / UNIT, top = (Y - y) * E + south / UNIT, w = side / UNIT
      return { part: !!part, props: { id, ...props }, rings: [[{ x: left, y: top }, { x: left + w, y: top }, { x: left + w, y: top + w }, { x: left, y: top + w }]] }
    })
    return { x, y, extent: E, shapes }
  }))
const measure = (list: Parameters<typeof place>[0]) => measureBuildings(place(list), CENTRE, '2026-12-16')

test('a building split between map tiles is one building of its full size', () => {
  // 1,200 m across: certain to cross a tile edge.
  const form = measure([{ id: 'a', east: -600, south: -600, side: 1200 }])
  expect(form.footprints.features.length).toBeGreaterThan(1)
  expect(form.count).toBe(1)
  expect(form.medianM2!).toBeCloseTo(1200 ** 2, -3)
  expect(form.builtPct).toBeCloseTo(36, 1)
})

test('only the ground inside the square counts', () => {
  const half = FORM_WINDOW_M / 2
  const form = measure([{ id: 'edge', east: half - 100, south: 0, side: 200 }, { id: 'out', east: half + 50, south: 0, side: 100 }])
  expect(form.count).toBe(1)
  expect(form.builtPct).toBeCloseTo((100 * 200) / FORM_WINDOW_M ** 2 * 100, 1)
  expect(form.medianM2).toBeNull() // cut by the edge, so its size is not known
})

test('ground under two overlapping outlines is counted once, a courtyard not at all', () => {
  const twice = measure([{ id: 'a', east: 0, south: 0, side: 400 }, { id: 'b', east: 0, south: 0, side: 400 }])
  expect(twice.count).toBe(2)
  expect(twice.builtPct).toBeCloseTo(4, 1)
  const tiles = place([{ id: 'a', east: 0, south: 0, side: 400 }])
  for (const { shapes } of tiles) for (const { rings } of shapes) {
    const [a, b, c] = rings[0], q = (b.x - a.x) / 4
    rings.push([{ x: a.x + q, y: a.y + q }, { x: a.x + q, y: c.y - q }, { x: c.x - q, y: c.y - q }, { x: c.x - q, y: a.y + q }])
  }
  expect(measureBuildings(tiles, CENTRE, '2026-12-16').builtPct).toBeCloseTo(3, 1)
})

test('a height stands only where the source gave one, and says who did', () => {
  const form = measure([
    { id: 'osm', east: 0, south: 0, side: 20, props: { height: 21, '@geometry_source': 'OpenStreetMap' } },
    { id: 'floors', east: 50, south: 0, side: 20, props: { num_floors: 5, '@geometry_source': 'OpenStreetMap' } },
    { id: 'ml', east: 100, south: 0, side: 20, props: { height: 8, '@geometry_source': 'Microsoft ML Buildings' } },
    { id: 'none', east: 150, south: 0, side: 20, props: { height: 0, '@geometry_source': 'Google Open Buildings' } },
  ])
  expect(form.coverage).toMatchObject({ total: 4, height: 1, floors: 1, estimated: 1, unknown: 1 })
  for (const { properties: p } of form.solids.features) expect(p!.h !== undefined).toBe(p!.src !== undefined)
  const unknown = form.footprints.features.filter((f) => f.properties?.h == null)
  expect(unknown.length).toBeGreaterThan(0)
  expect(unknown.every((f) => f.properties?.h == null && f.properties?.src == null)).toBe(true)
  expect(form.tracedPct).toBe(50)
})

test('a building modelled in parts is drawn once', () => {
  const form = measure([
    { id: 'whole', east: 0, south: 0, side: 40, props: { height: 60 } },
    { id: 'tower', east: 0, south: 0, side: 10, part: true, props: { building_id: 'whole', height: 60, min_height: 10 } },
    { id: 'blank', east: 20, south: 0, side: 10, part: true, props: { building_id: 'whole' } },
  ])
  expect(form.count).toBe(1)
  expect(form.solids.features.map((f) => f.properties!.base)).toEqual([10])
})

test('clipping keeps the exact area of a shape with a notch', () => {
  const ring = clipRing([{ x: -5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 5, y: 10 }, { x: 5, y: 5 }, { x: -5, y: 5 }], { x0: 0, y0: 0, x1: 8, y1: 8 })
  const area = ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p.x * q.y - q.x * p.y }, 0) / 2
  expect(area).toBeCloseTo(8 * 5 + 3 * 3, 6)
})

// ── Land cover
const SIZE = 260
const paint = (at: (x: number, y: number) => number[]) => new Uint8ClampedArray(Array.from({ length: SIZE * SIZE }, (_, i) => at(i % SIZE, Math.floor(i / SIZE))).flat())
const TREE = [0, 100, 0, 255], BUILT = [250, 0, 0, 255], NOTHING = [0, 0, 0, 0], STRANGE = [1, 2, 3, 255]
const box = squareAround(CENTRE, SIZE * 10)
const at = (px: number, py: number): [number, number] => [box.west + ((px + 0.5) / SIZE) * (box.east - box.west), box.north - ((py + 0.5) / SIZE) * (box.north - box.south)]

test('green is counted inside the square and reaches 300 m, no further', () => {
  // Ten by five pixels: exactly half a hectare.
  const g = measureCover(paint((x, y) => (x >= 100 && x < 110 && y >= 100 && y < 105 ? TREE : BUILT)), SIZE, CENTRE)
  expect(g.treePct).toBeCloseTo((50 / 40_000) * 100, 6)
  expect(g.near(...at(70, 102))).toBe(true)
  expect(g.near(...at(69, 102))).toBe(false)
  // One pixel smaller is not a green space anybody would walk to.
  const small = measureCover(paint((x, y) => (x >= 100 && x < 110 && y >= 100 && y < 105 && !(x === 100 && y === 100) ? TREE : BUILT)), SIZE, CENTRE)
  expect(small.near(...at(101, 102))).toBe(false)
})

test('ground the satellite map did not answer for is a gap, never bare city', () => {
  for (const gap of [NOTHING, STRANGE]) expect(() => measureCover(paint((x) => (x < 120 ? gap : BUILT)), SIZE, CENTRE)).toThrow(/not read/)
})

test('each city asks for the land-cover sheet it stands on', () => {
  const sheets = (at: [number, number]) => coverUrls(at).map((url) => /v200_(\w{7})/.exec(url)![1])
  expect(sheets([2.17, 41.39])).toEqual(['N39E000'])
  expect(sheets([-47.88, -15.79])).toEqual(['S18W048'])
  expect(sheets([103.85, 1.29])).toEqual(['N00E102'])
  // Warsaw stands across the 21st meridian.
  expect(sheets([21.0122, 52.2297])).toEqual(['N51E018', 'N51E021'])
})
