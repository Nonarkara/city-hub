import { expect, test } from '@playwright/test'
import { cookedGeoJSON, type CityCooked } from '../src/lib/cooked-export'
import { methodNote } from '../src/lib/method-notes'
import { copy } from '../src/lib/compare-copy'

const city = { id: 'a', name: 'A', center: [2.17, 41.39] as [number, number] }

test('missing height, minute and source stay null, never filled in', () => {
  const row: CityCooked = {
    city,
    buildings: {
      solids: { type: 'FeatureCollection', features: [
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { h: 12, src: 'height', by: 'OpenStreetMap' } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[2, 0], [3, 0], [3, 1], [2, 0]]] }, properties: {} },
      ] },
      coverage: { total: 2, height: 1, floors: 0, satellite: 0, unknown: 1, osmDate: '2026-12-16' },
    } as never,
    walk: { streets: { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]]] }, properties: { t: 4.25 } },
      { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [[[1, 1], [2, 2]]] }, properties: {} },
    ] }, rails: { type: 'FeatureCollection', features: [] }, start: city.center, reach: [], detour: null, release: '2026-12-16' },
    stops: { points: { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [2.17, 41.39] }, properties: { name: 'Centre' } },
    ] }, count: 1 },
  }
  const geo = cookedGeoJSON([row], '2026-12-27')
  expect(geo.properties.source).toBe('Overture Maps + OpenStreetMap')
  expect(geo.properties.release).toBe('2026-12-16')
  expect(geo.properties.date).toBe('2026-12-27')
  expect(geo.properties.centre).toEqual(city.center)
  expect(geo.properties.square_size).toBe(2000)
  expect(geo.properties.app_version).toBe('0.9.4')
  expect(geo.properties.caveats.length).toBeGreaterThan(0)
  const buildings = geo.features.filter((f) => f.properties?.layer === 'building')
  expect(buildings[0].properties).toMatchObject({ height: 12, height_source: 'height' })
  expect(buildings[1].properties).toMatchObject({ height: null, height_source: null })
  const streets = geo.features.filter((f) => f.properties?.layer === 'street')
  expect(streets[0].properties?.minute).toBe(4.25)
  expect(streets[1].properties?.minute).toBeNull()
})

test('a city whose layers failed is still exported, with nulls and a caveat', () => {
  const geo = cookedGeoJSON([{ city, buildings: null, walk: null, stops: null }], '2026-12-27')
  expect(geo.features).toEqual([])
  expect(geo.properties.source).toBeNull()
  expect(geo.properties.release).toBeNull()
  expect(geo.properties.caveats.some((c) => /could not be read/.test(c))).toBe(true)
})

test('each lens has a method note in English, Thai and Chinese', () => {
  for (const lang of ['en', 'th', 'zh'] as const) {
    for (const lens of ['figure', 'green', 'shade', 'move', 'syntax', 'terrain'] as const) {
      const note = methodNote(lens, lang)
      expect(note.measured.length).toBeGreaterThan(20)
      expect(note.scale.length).toBeGreaterThan(10)
      expect(note.cannot.length).toBeGreaterThan(10)
    }
  }
  expect(methodNote('move', 'en').cannot).toMatch(/1,200 m/)
  expect(copy('en', 'Walked at 4.8 km/h along streets; the ring is the straight-line reach.')).toBe('Walked at 4.8 km/h along streets; the ring is the straight-line reach.')
  expect(copy('th', 'Walked at 4.8 km/h along streets; the ring is the straight-line reach.')).toContain('4.8')
  expect(copy('zh', 'none mapped')).toBe('地图未标注')
})
