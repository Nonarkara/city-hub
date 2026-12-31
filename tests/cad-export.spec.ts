import { expect, test } from '@playwright/test'
import { buildPlaceDxf, cadZipName, packCadZip, triangleArea, triangulate, zipStore } from '../src/lib/cad-export'
import type { CityCooked } from '../src/lib/cooked-export'
import { localMetres } from '../src/lib/terrain-contours'

const M = 111_320

function rect(centre: [number, number], east0: number, north0: number, w: number, h: number): GeoJSON.Polygon {
  const cos = Math.cos((centre[1] * Math.PI) / 180)
  const ll = (x: number, y: number): [number, number] => [centre[0] + x / (M * cos), centre[1] + y / M]
  return { type: 'Polygon', coordinates: [[ll(east0, north0), ll(east0 + w, north0), ll(east0 + w, north0 + h), ll(east0, north0 + h), ll(east0, north0)]] }
}

function cooked(city: CityCooked['city'], features: GeoJSON.Feature[]): CityCooked {
  return {
    city,
    buildings: {
      solids: { type: 'FeatureCollection', features },
      footprints: { type: 'FeatureCollection', features },
      coverage: { total: features.length, height: 1, floors: 0, satellite: 0, unknown: 0, osmDate: '2026-12-16' },
    } as never,
    walk: { streets: { type: 'FeatureCollection', features: [] }, rails: { type: 'FeatureCollection', features: [] }, start: city.center, reach: [], detour: null, release: '2026-12-16' } as never,
    stops: { points: { type: 'FeatureCollection', features: [] }, count: 0 },
  }
}

function extents(dxf: string, layer: string) {
  const lines = dxf.split('\n')
  const start = lines.findIndex((l, i) => l === '2' && lines[i - 1] === 'ENTITIES')
  const xs: number[] = [], ys: number[] = [], zs: number[] = []
  let kind = '', on = false
  for (let i = Math.max(0, start); i < lines.length - 1; i += 2) {
    const code = lines[i], value = lines[i + 1]
    if (code === '0') { kind = value; on = false; continue }
    if (code === '8') on = value === layer && (kind === '3DFACE' || kind === 'VERTEX' || kind === 'POINT')
    if (!on) continue
    if (code === '10' || code === '11' || code === '12' || code === '13') xs.push(Number(value))
    if (code === '20' || code === '21' || code === '22' || code === '23') ys.push(Number(value))
    if (code === '30' || code === '31' || code === '32' || code === '33') zs.push(Number(value))
  }
  return { xs, ys, zs, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), minZ: Math.min(...zs), maxZ: Math.max(...zs) }
}

for (const side of [2000, 500] as const) {
  for (const centre of [[100.5, 13.75], [-74.1, 40.9], [18.4, -33.9], [-58.4, -34.6]] as Array<[number, number]>) {
    test(`a 20 × 10 m building 12 m high east of ${centre} in a ${side} m square`, () => {
      const city = { id: 't', name: 'Test', center: centre, side: side === 2000 ? undefined : 500 }
      const feature: GeoJSON.Feature = { type: 'Feature', properties: { h: 12, src: 'height' }, geometry: rect(centre, 40, -5, 20, 10) }
      const { dxf, meta } = buildPlaceDxf(cooked(city, [feature]), { mode: 'flat', terrain: null, exportedOn: '2026-12-31', includeContours: false })
      expect(dxf).toContain('AC1021')
      expect(dxf).toContain('$INSUNITS')
      expect(meta.square_size).toBe(side)
      const box = extents(dxf, 'BUILDINGS_RECORDED')
      expect(box.minX).toBeGreaterThan(0)
      expect(box.maxX - box.minX).toBeCloseTo(20, 0)
      expect(box.maxY - box.minY).toBeCloseTo(10, 0)
      expect(box.maxZ - box.minZ).toBeCloseTo(12, 1)
      expect(dxf).not.toMatch(/NaN|Infinity/)
    })
  }
}

test('a courtyard stays open: roof area is outer minus hole', () => {
  const outer: Array<[number, number]> = [[0, 0], [20, 0], [20, 20], [0, 20]]
  const hole: Array<[number, number]> = [[5, 5], [5, 15], [15, 15], [15, 5]]
  const tris = triangulate(outer, [hole])
  expect(triangleArea(tris)).toBeCloseTo(400 - 100, 0)
})

test('MultiPolygon buildings export every part', () => {
  const centre: [number, number] = [2.17, 41.39]
  const a = rect(centre, 10, 10, 8, 8)
  const b = rect(centre, 30, 10, 8, 8)
  const feature: GeoJSON.Feature = {
    type: 'Feature', properties: { h: 9, src: 'height' },
    geometry: { type: 'MultiPolygon', coordinates: [a.coordinates, b.coordinates] },
  }
  const { dxf, meta } = buildPlaceDxf(cooked({ id: 'm', name: 'M', center: centre }, [feature]), { mode: 'flat', terrain: null, exportedOn: '2026-12-31', includeContours: false })
  expect(meta.counts.recorded).toBe(2)
  const box = extents(dxf, 'BUILDINGS_RECORDED')
  expect(box.maxX).toBeGreaterThan(30)
})

test('unknown heights are flat outlines with null metadata height; estimated on their own layer; raised parts start at base', () => {
  const centre: [number, number] = [2.17, 41.39]
  const missing: GeoJSON.Feature = { type: 'Feature', properties: {}, geometry: rect(centre, 10, 0, 10, 10) }
  const estimated: GeoJSON.Feature = { type: 'Feature', properties: { h: 15, src: 'floors' }, geometry: rect(centre, 30, 0, 10, 10) }
  const raised: GeoJSON.Feature = { type: 'Feature', properties: { h: 20, src: 'height', base: 6 }, geometry: rect(centre, 50, 0, 10, 10) }
  const zero: GeoJSON.Feature = { type: 'Feature', properties: { h: 0, src: 'height' }, geometry: rect(centre, 70, 0, 10, 10) }
  const { dxf, meta } = buildPlaceDxf(cooked({ id: 'h', name: 'H', center: centre }, [missing, estimated, raised, zero]), { mode: 'flat', terrain: null, exportedOn: '2026-12-31', includeContours: false })
  expect(dxf).toContain('BUILDINGS_HEIGHT_MISSING')
  expect(dxf).toContain('BUILDINGS_ESTIMATED')
  expect(meta.counts.missing).toBe(2)
  expect(meta.counts.estimated).toBe(1)
  expect(meta.counts.recorded).toBe(1)
  const miss = extents(dxf, 'BUILDINGS_HEIGHT_MISSING')
  expect(miss.maxZ).toBeCloseTo(miss.minZ, 5)
  const rec = extents(dxf, 'BUILDINGS_RECORDED')
  expect(rec.minZ).toBeCloseTo(6, 1)
  expect(rec.maxZ).toBeCloseTo(20, 1)
  expect(JSON.stringify(meta)).not.toMatch(/"h":\s*0/)
})

test('Thai and Chinese place names survive a UTF-8 read of the DXF', () => {
  const centre: [number, number] = [100.49, 13.75]
  const { dxf } = buildPlaceDxf(cooked({ id: 'bkk', name: 'กรุงเทพฯ 北京', center: centre }, []), { mode: 'flat', terrain: null, exportedOn: '2026-12-31', includeContours: false })
  const round = new TextDecoder('utf-8').decode(new TextEncoder().encode(dxf))
  expect(round).toContain('กรุงเทพฯ')
  expect(round).toContain('北京')
})

test('several places make one ZIP name and separate DXF origins', () => {
  expect(cadZipName(['bangkok', 'kranj'])).toBe('cityhub-bangkok-kranj-cad.zip')
  const a = buildPlaceDxf(cooked({ id: 'a', name: 'A', center: [0, 0] }, [{ type: 'Feature', properties: { h: 5, src: 'height' }, geometry: rect([0, 0], 10, 0, 10, 10) }]), { mode: 'flat', terrain: null, exportedOn: '2026-12-31', includeContours: false })
  const b = buildPlaceDxf(cooked({ id: 'b', name: 'B', center: [10, 10] }, [{ type: 'Feature', properties: { h: 5, src: 'height' }, geometry: rect([10, 10], 10, 0, 10, 10) }]), { mode: 'flat', terrain: null, exportedOn: '2026-12-31', includeContours: false })
  const zip = zipStore([
    { name: 'cityhub-a.dxf', data: new TextEncoder().encode(a.dxf) },
    { name: 'cityhub-b.dxf', data: new TextEncoder().encode(b.dxf) },
  ])
  expect(zip[0]).toBe(0x50)
  expect(new TextDecoder().decode(zip)).toContain('cityhub-a.dxf')
  expect(new TextDecoder().decode(zip)).toContain('cityhub-b.dxf')
  const boxA = extents(a.dxf, 'BUILDINGS_RECORDED')
  const boxB = extents(b.dxf, 'BUILDINGS_RECORDED')
  expect(boxA.minX).toBeGreaterThan(0)
  expect(boxB.minX).toBeGreaterThan(0)
  expect(localMetres([0, 0], [0, 0])).toEqual([0, 0])
  void packCadZip
})
