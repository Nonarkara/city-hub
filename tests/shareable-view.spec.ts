import { expect, test } from '@playwright/test'
import { parseShareView, serializeShareView } from '../src/lib/shareable-view'

const VALID_BASEMAPS = ['esri-imagery', 'nasa-true-color', 'nasa-ndvi', 'osm-standard']
const VALID_CITIES = ['bangkok', 'kranj', 'singapore', 'tallinn', 'barcelona']

test('default pair URLs stay compact and backward compatible', () => {
  const query = serializeShareView({
    cityId: 'kranj',
    basemap: 'esri-imagery',
    date: '2026-12-25',
    overlays: [],
    globeView: false,
    splitOpen: true,
    compareLens: null,
    compareElement: 'paths',
    compareMinutes: 10,
    compareHour: 15,
    compareWeather: 'off',
    compare3d: false,
    comparePaneCities: ['kranj', 'bangkok'],
  })
  expect(query).toBe('city=kranj&lens=esri-imagery&date=2026-12-25')

  const parsed = parseShareView('?city=kranj&lens=esri-imagery', VALID_BASEMAPS, VALID_CITIES)
  expect(parsed.cityKey).toBe('kranj')
  expect(parsed.lens).toBe('esri-imagery')
  expect(parsed.mode).toBe('compare')
  expect([parsed.ground, parsed.over]).toEqual([null, null])
  expect(parsed.min).toBe(10)
  expect(parsed.is3d).toBe(false)
})

test('compare Movement, 3D, and custom cities round-trip cleanly', () => {
  const query = serializeShareView({
    cityId: 'bangkok',
    basemap: 'esri-imagery',
    date: '2026-12-25',
    overlays: ['night', 'radar'],
    globeView: false,
    splitOpen: true,
    compareGround: 'green',
    compareOver: 'move',
    compareFlow: 'through',
    compareElement: 'all',
    compareMinutes: 6,
    compareHour: 15,
    compareWeather: 'off',
    compare3d: true,
    comparePaneCities: ['bangkok', 'singapore', 'tallinn'],
  })
  const parsed = parseShareView(`?${query}`, VALID_BASEMAPS, VALID_CITIES)
  expect([parsed.ground, parsed.over]).toEqual(['green', 'move'])
  expect(parsed.min).toBe(6)
  expect(parsed.is3d).toBe(true)
  expect(parsed.cities).toEqual(['bangkok', 'singapore', 'tallinn'])
  expect(parsed.overlays).toEqual(['night', 'radar'])
})

test('city image element and cockpit mode round-trip cleanly', () => {
  const imageQuery = serializeShareView({
    cityId: 'bangkok',
    basemap: 'esri-imagery',
    date: '',
    overlays: [],
    globeView: false,
    splitOpen: true,
    compareGround: null,
    compareOver: 'image',
    compareFlow: 'through',
    compareElement: 'edges',
    compareMinutes: 10,
    compareHour: 15,
    compareWeather: 'off',
    compare3d: false,
    comparePaneCities: ['bangkok', 'kranj'],
  })
  const parsedImg = parseShareView(`?${imageQuery}`, VALID_BASEMAPS, VALID_CITIES)
  expect([parsedImg.ground, parsedImg.over]).toEqual([null, 'image'])
  expect(parsedImg.el).toBe('edges')

  const cockpitQuery = serializeShareView({
    cityId: 'bangkok',
    basemap: 'esri-imagery',
    date: '',
    overlays: [],
    globeView: false,
    splitOpen: false,
    compareGround: 'figure',
    compareOver: 'move',
    compareFlow: 'through',
    compareElement: 'edges',
    compareMinutes: 6,
    compareHour: 15,
    compareWeather: 'off',
    compare3d: true,
    comparePaneCities: ['bangkok', 'singapore'],
  })
  expect(cockpitQuery).toContain('mode=cockpit')
  expect(cockpitQuery).not.toContain('view=')
  expect(cockpitQuery).not.toContain('cities=')
  expect(parseShareView(`?${cockpitQuery}`, VALID_BASEMAPS, VALID_CITIES).mode).toBe('cockpit')
})

test('unknown cities, out-of-range minutes, and invalid lens values are clamped/dropped', () => {
  const parsed = parseShareView(
    '?view=bogus&el=fake&min=99&cities=bangkok,mars,singapore',
    VALID_BASEMAPS,
    VALID_CITIES,
  )
  expect([parsed.ground, parsed.over, parsed.flow]).toEqual([null, null, 'through'])
  expect(parsed.el).toBe('all')
  expect(parsed.min).toBe(12)
  expect(parsed.cities).toEqual(['bangkok', 'singapore'])
})

test('the hour of the sun and the weather over 3D travel in the link', () => {
  const state = {
    cityId: 'bangkok', basemap: 'esri-imagery', date: '', overlays: [], globeView: false, splitOpen: true,
    compareGround: 'shade' as const, compareOver: 'syntax' as const, compareFlow: 'to' as const, compareElement: 'all' as const, compareMinutes: 10, compareHour: 8,
    compareWeather: 'snow' as const, compare3d: true, comparePaneCities: ['bangkok', 'kranj'],
  }
  const back = parseShareView(`?${serializeShareView(state)}`, VALID_BASEMAPS, VALID_CITIES)
  expect([back.ground, back.over, back.flow, back.hour, back.weather]).toEqual(['shade', 'syntax', 'to', 8, 'snow'])
  expect(serializeShareView({ ...state, compare3d: false })).not.toContain('wx=')
  const bad = parseShareView('?view=shade&hour=99&wx=locusts', VALID_BASEMAPS, VALID_CITIES)
  expect([bad.hour, bad.weather]).toEqual([18, 'off'])
})

test('links from before there were two groups open what they showed then', () => {
  const at = (q: string) => { const v = parseShareView(q, VALID_BASEMAPS, VALID_CITIES); return [v.ground, v.over, v.el] }
  expect(at('?view=move&min=6')).toEqual(['figure', 'move', 'all'])
  expect(at('?view=image')).toEqual([null, 'image', 'paths'])
  expect(at('?view=image&el=edges')).toEqual([null, 'image', 'edges'])
  expect(at('?view=green')).toEqual(['green', null, 'all'])
})

test('old links stay without contours; contours=1 round-trips', () => {
  expect(parseShareView('?city=bangkok&view=figure', VALID_BASEMAPS, VALID_CITIES).contours).toBe(false)
  const query = serializeShareView({
    cityId: 'bangkok', basemap: 'esri-imagery', date: '', overlays: [], globeView: false, splitOpen: true,
    compareGround: 'figure', compareOver: null, compareFlow: 'through', compareElement: 'all', compareMinutes: 10, compareHour: 15,
    compareWeather: 'off', compare3d: false, comparePaneCities: ['bangkok', 'kranj'], compareContours: true,
  })
  expect(query).toContain('contours=1')
  expect(parseShareView(`?${query}`, VALID_BASEMAPS, VALID_CITIES).contours).toBe(true)
})
