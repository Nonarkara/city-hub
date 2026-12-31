import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import baked from '../src/data/city-measures.json' with { type: 'json' }
import { GRID, fillRings, measureCover, packBuildings, packGreen, squareAround, unpackBuildings, unpackGreen, FORM_WINDOW_M, type PackedBuildings, type PackedGreen } from '../src/data/city-form'
import { placeFile, prepared } from '../src/data/prepared'
import { MEASURES } from '../src/lib/measures'

const walks = JSON.parse(readFileSync('public/data/walk.json', 'utf8')) as { release: string; places: Array<{ hub?: string; reach: number[] }> }
/** The version in each key is written in the fetcher; read it there, so a bumped
 *  measurer with old prepared files fails here instead of quietly going live. */
const source = ['city-form', 'city-syntax', 'whole-image'].map((f) => readFileSync(`src/data/${f}.ts`, 'utf8')).join('\n')
const keys = ['buildings', 'green', 'walk', 'syntax', 'whole-image'].map((part) => new RegExp(`form/${part}/v\\d+/`).exec(source)![0])
const read = (key: string) => {
  const file = `public${placeFile(key)}`
  expect(existsSync(file), `${file}: run npm run bake:places`).toBe(true)
  return JSON.parse(readFileSync(file, 'utf8')) as { key: string; body: any }
}

for (const city of CITIES) test(`${city.id}: the prepared maps say what the measurers said`, () => {
  const [buildings, green, walk, syntax, whole] = keys.map((k) => {
    const saved = read(k + city.center.join())
    expect(saved.key).toBe(k + city.center.join())
    return saved.body
  })
  const form = unpackBuildings(buildings as PackedBuildings), ground = unpackGreen(green as PackedGreen)

  // Each figure against the published table, which a separate run of the live measurers wrote.
  const row = baked.cities.find((c) => c.id === city.id)!
  const reading = { buildings: form, green: ground, walk, syntax }
  for (const m of MEASURES) expect(m.value(reading), m.id).toBeCloseTo(row.values[m.id as keyof typeof row.values]!, 3)
  expect(new Set([form.coverage.osmDate, walk.release, syntax.release])).toEqual(new Set([row.releases.buildings]))
  // The other sites copy /data/walk.json: this site must not say something else.
  const told = walks.places.find((p) => p.hub === city.id)!
  expect(walk.release).toBe(walks.release)
  for (let t = 1; t < told.reach.length; t++) expect(walk.reach[t]).toBeCloseTo(told.reach[t], 0)
  expect(whole.amount.paths).toBeGreaterThan(0)

  // The picture is the figure: the outlines in the file, filled in again, cover what it says.
  const win = squareAround(city.center, FORM_WINDOW_M), filled = new Uint8Array(GRID * GRID)
  const merc = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180)), top = merc(win.north), tall = top - merc(win.south)
  for (const f of form.footprints.features) fillRings((f.geometry as GeoJSON.MultiPolygon).coordinates.flat().map((ring) => ring.slice(0, -1).map(([lng, lat]) => ({
    x: ((lng - win.west) / (win.east - win.west)) * GRID, y: ((top - merc(lat)) / tall) * GRID,
  }))), (from, to) => filled.fill(1, from, to))
  expect((filled.reduce((a, b) => a + b, 0) / filled.length) * 100).toBeCloseTo(form.builtPct, 0)
})

test('packing loses nothing: solids keep their shape, green keeps its 300 m', () => {
  const geometry: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }
  const form = { footprints: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: {} }] },
    solids: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: { h: 9, name: 'Hall' } }, { type: 'Feature', geometry: { ...geometry }, properties: { h: 3 } }] } } as unknown as Parameters<typeof packBuildings>[0]
  const packed = packBuildings(form)
  expect(packed.solids[0]).toEqual({ at: 0, properties: { h: 9, name: 'Hall' } })
  expect(unpackBuildings(JSON.parse(JSON.stringify(packed)))).toEqual(form)

  // One hectare of trees in the north-west corner, bare ground elsewhere.
  const size = 260, rgba = new Uint8ClampedArray(size * size * 4)
  for (let i = 0; i < size * size; i++) rgba.set(i % size < 40 && i < 40 * size ? [0, 100, 0, 255] : [180, 180, 180, 255], i * 4)
  const live = measureCover(rgba, size, [14, 46]), back = unpackGreen(JSON.parse(JSON.stringify(packGreen(live, [14, 46]))))
  const win = squareAround([14, 46], FORM_WINDOW_M)
  expect([back.greenPct, back.treePct, back.waterPct, back.cover]).toEqual([live.greenPct, live.treePct, live.waterPct, live.cover])
  expect([back.near(win.west, win.north), back.near(win.east, win.south)]).toEqual([true, false])
  expect(() => unpackGreen({ size, centre: [14, 46], cover: '0' })).toThrow()
})

test('a file made for another centre, version or city is never used', async () => {
  const kranj = CITIES.find((c) => c.id === 'kranj')!, key = `form/walk/v2/${kranj.center.join()}`
  const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch }, real = g.fetch
  g.window = {}
  let asked = 0
  const answer = (body: string) => { g.fetch = async () => { asked++; return new Response(body) } }
  try {
    answer(JSON.stringify({ key, body: 'prepared' })); expect(await prepared(key, async () => 'live')).toBe('prepared')
    answer(JSON.stringify({ key: 'form/walk/v1/0,0', body: 'prepared' })); expect(await prepared(key, async () => 'live')).toBe('live')
    answer('<!doctype html>'); expect(await prepared(key, async () => 'live')).toBe('live') // the site answers a missing file with its front page
    asked = 0
    expect(await prepared('form/walk/v2/1,1', async () => 'live')).toBe('live') // a typed city
    g.window = { __measureLive: true }
    expect(await prepared(key, async () => 'live')).toBe('live')
    expect(asked).toBe(0)
  } finally { g.fetch = real; delete g.window }
})
