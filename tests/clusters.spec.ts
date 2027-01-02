import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import { CLUSTERS, CLUSTER_SIDE_M, CLIENT_CITIES, HISTORIES, PLACES } from '../src/config/clusters'
import CLUSTER_PLACES from '../src/data/clusters.json' with { type: 'json' }
import { coverUrls, GRID, measureBuildings, sideKey, squareAround, unpackBuildings, type PackedBuildings, type RawTile } from '../src/data/city-form'
import { castShade, shadedPct, shadeGrid } from '../src/data/city-shade'
import { placeFile } from '../src/data/prepared'
import { buildCompareSummary } from '../src/lib/compare-summary'
import { embedUrl, parseEmbed } from '../src/lib/embed'
import { packCity, siteCity, unpackCity } from '../src/lib/typed-cities'

test('every cluster stands on a named object, and none is a city', () => {
  expect(CLUSTERS).toHaveLength(12)
  const all = [...CITIES, ...CLUSTERS]
  for (const key of ['id', 'hudClockLabel'] as const) expect(new Set(all.map((c) => c[key])).size).toBe(all.length)
  for (const c of CLUSTER_PLACES) {
    expect(c.osm, c.id).toMatch(/^(node|way|relation)\/\d+$/)
    expect(c.place, c.id).toBeTruthy()
    expect(() => new Intl.DateTimeFormat('en', { timeZone: c.timezone })).not.toThrow()
  }
})

test('a house of 100 m² is 0.04% of 500 m and 0.0025% of 2 km', () => {
  // The same house at the centre, measured in both squares.
  const centre: [number, number] = [0, 0], n = 2 ** 14, half = (5 / 111_320 / 360) * n
  const at = 0.5 * n, x = at - 0.5
  const box = (e: number): RawTile => ({ x, y: x, extent: e, shapes: [{ part: false, props: { id: 'a' }, rings: [[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: (0.5 + a * half) * e, y: (0.5 + b * half) * e }))] }] })
  const small = measureBuildings([box(4096)], centre, '2026-12-16', 500), large = measureBuildings([box(4096)], centre, '2026-12-16')
  expect(small.builtPct).toBeCloseTo(0.04, 3)
  expect(large.builtPct).toBeLessThan(small.builtPct / 10)
  expect(small.perKm2).toBe(4)
  expect(large.perKm2).toBe(0.25)
})

test('a shadow is as long in metres whatever the size of the square', () => {
  const long = (side: number) => {
    const w = squareAround([0, 0], 20), ring = [[w.west, w.south], [w.east, w.south], [w.east, w.north], [w.west, w.north], [w.west, w.south]]
    const grid = shadeGrid([0, 0], { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { h: 40 }, geometry: { type: 'Polygon', coordinates: [ring] } }] }, undefined, side)
    const dark = castShade(grid, { azimuth: 90, altitude: 45 })
    let cells = 0
    for (let i = 0; i < GRID; i++) cells += dark[(GRID / 2) * GRID + i]
    return cells * grid.cell
  }
  expect(long(500)).toBeCloseTo(40, -0.5)
  expect(Math.abs(long(500) - long(2000))).toBeLessThan(4)
})

test('a building outside a small square shades it, and only the square is counted', () => {
  // 40 m tall, 100 m west of a 500 m square: at 15 degrees its shadow is 149 m long.
  const m = 1 / 111_320, x = -350 * m, h = 20 * m
  const ring = [[x - h, -h], [x + h, -h], [x + h, h], [x - h, h], [x - h, -h]]
  const grid = shadeGrid([0, 0], { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { h: 40 }, geometry: { type: 'Polygon', coordinates: [ring] } }] }, undefined, 1000)
  const share = shadedPct({ ...grid, rim: 250 }, castShade(grid, { azimuth: 270, altitude: 15 }))
  // About 69 m by 40 m of it falls inside.
  expect(share).toBeGreaterThan(0.9)
  expect(share).toBeLessThan(1.3)
})

test('a small square never takes the figures of a large one', () => {
  const lilong = CLUSTERS.find((c) => c.id === 'shanghai-lilong')!, at = lilong.center.join()
  expect(placeFile(`form/buildings/v2/${at}${sideKey(lilong)}`)).toBe('/data/places/shanghai-lilong/buildings-500.json')
  expect(placeFile(`form/buildings/v2/${at}`)).toBe('/data/places/shanghai-lilong/buildings.json')
  expect(sideKey(CITIES[0])).toBe('')
  expect(coverUrls(lilong.center, 500)[0]).toContain('/110x110.png')
  expect(coverUrls(lilong.center)[0]).toContain('/260x260.png')
})

test('the size travels with an embed line, a link and a square moved by hand', () => {
  const c = CLUSTERS[0]
  const url = embedUrl(c, { ground: 'figure', over: null, is3d: false, flow: 'through', min: 10, hour: 15, el: null })
  expect(parseEmbed(new URL(url).search)?.city.side).toBe(CLUSTER_SIDE_M)
  expect(parseEmbed(new URL(url).search)?.city.place).toBe(c.place)
  expect(parseEmbed('?at=1,2&side=77')?.city.side).toBeUndefined()
  expect(unpackCity(packCity(siteCity(c, [c.center[0] + 0.01, c.center[1]], CLUSTERS)))).toMatchObject({ side: CLUSTER_SIDE_M, hudClockLabel: `${c.hudClockLabel}·1` })
  expect(unpackCity(packCity(CITIES[0]))?.side).toBeUndefined()
})

test('a cluster and a city are shown side by side, never ranked', () => {
  const say = (cities: typeof CITIES, over: 'move' | null = null) => buildCompareSummary({
    cities, ground: 'figure', over, cityElement: null, minutes: 10, hour: 15, liveByCity: {},
    paneDataByCity: Object.fromEntries(cities.map((c, i) => [c.id, { buildings: { builtPct: 20 + i * 10, count: 5 } as never }])),
  })
  expect(say([CLUSTERS[0], CITIES[0]]).headline).toMatch(/^Not ranked/)
  expect(say([CLUSTERS[0], CLUSTERS[1]]).headline).toMatch(/highest/)
  expect(say([CLUSTERS[0], CLUSTERS[1]]).copyText).toContain('500 × 500 m')
  expect(say([CITIES[0], CITIES[1]]).copyText).toContain('2 × 2 km')
})

for (const c of CLUSTERS) test(`${c.name}: its prepared outlines are its own square, and full enough to read`, () => {
  const file = JSON.parse(readFileSync(`public${placeFile(`form/buildings/v2/${c.center.join()}${sideKey(c)}`)}`, 'utf8')) as { key: string; body: PackedBuildings }
  expect(file.key).toBe(`form/buildings/v2/${c.center.join()}/500`)
  const form = unpackBuildings(file.body), win = squareAround(c.center, 500.5)
  expect(form.perKm2).toBeCloseTo(form.count / 0.25, 1)
  expect(form.count).toBeGreaterThan(90)
  for (const f of form.footprints.features) for (const [lng, lat] of (f.geometry as GeoJSON.MultiPolygon).coordinates.flat(2)) {
    expect(lng >= win.west && lng <= win.east && lat >= win.south && lat <= win.north).toBe(true)
  }
})

test('client cities are prepared, and listed or ranked nowhere', () => {
  expect(CLIENT_CITIES).toHaveLength(5)
  for (const c of CLIENT_CITIES) {
    expect(CITIES.some((p) => p.id === c.id)).toBe(false)
    for (const part of ['buildings', 'green', 'walk', 'syntax', 'whole-image']) expect(existsSync(`public/data/places/${c.id}/${part}.json`), `${c.id} ${part}`).toBe(true)
    expect(placeFile(`form/syntax/v1/${c.center.join()}`)).toBe(`/data/places/${c.id}/syntax.json`)
    expect(PLACES.some((p) => p.id === c.id)).toBe(false)
  }
})

for (const id of HISTORIES) test(`${id}: its history is built, every mark has its source, and the map is its own square`, () => {
  const html = readFileSync(`${id}.html`, 'utf8'), c = CLUSTERS.find((one) => one.id === id)!
  expect(readFileSync('vite.config.ts', 'utf8')).toContain(`'${id}.html'`)
  const cited = new Set([...html.matchAll(/href="#(s\d+)"/g)].map((m) => m[1])), listed = [...html.matchAll(/<li id="(s\d+)"/g)].map((m) => m[1])
  expect([...cited].sort()).toEqual([...listed].sort())
  const src = /<iframe src="([^"]+)"/.exec(html)![1].replaceAll('&amp;', '&')
  expect(parseEmbed(new URL(src, 'https://x.org').search)).toMatchObject({ sat: false, city: { center: c.center, side: CLUSTER_SIDE_M, place: c.place } })
})
