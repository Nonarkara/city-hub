import { expect, test } from '@playwright/test'
import { finestScale, fromGround, metresPerPixel, toGround, WIDEST_MPP, zoomForScale, type CameraView, type LngLat } from '../src/lib/linked-camera'

const linkView = (view: CameraView, from: LngLat, to: LngLat) => fromGround(toGround(view, from), to)

const BKK: [number, number] = [100.5018, 13.7563]
const KRANJ: [number, number] = [14.3557, 46.2408]
const KM = 1 / 111.195 // degrees of latitude

test('equal zoom is not equal scale, which is why this exists', () => {
  expect(metresPerPixel(BKK[1], 14) / metresPerPixel(KRANJ[1], 14)).toBeCloseTo(1.404, 2)
  expect(metresPerPixel(0, 0)).toBeCloseTo(78271.5, 0)
})

test('linked panes conserve metres per pixel, through a pan', () => {
  const view = { center: [KRANJ[0] + 0.01, KRANJ[1] + 2 * KM] as [number, number], zoom: 15.2, bearing: 30, pitch: 45 }
  const there = linkView(view, KRANJ, BKK)
  expect(metresPerPixel(there.center[1], there.zoom)).toBeCloseTo(metresPerPixel(view.center[1], view.zoom), 6)
  // 2 km north in Kranj is 2 km north in Bangkok, and east is the same metres.
  expect(there.center[1] - BKK[1]).toBeCloseTo(2 * KM, 9)
  const rad = (d: number) => Math.cos((d * Math.PI) / 180)
  expect((there.center[0] - BKK[0]) * rad(there.center[1])).toBeCloseTo(0.01 * rad(view.center[1]), 9)
  expect([there.bearing, there.pitch]).toEqual([30, 45])
})

test('a round trip comes back to the same place', () => {
  const view = { center: [KRANJ[0] - 0.02, KRANJ[1] - KM] as [number, number], zoom: 13, bearing: 0, pitch: 0 }
  const back = linkView(linkView(view, KRANJ, BKK), BKK, KRANJ)
  expect(back.center[0]).toBeCloseTo(view.center[0], 9)
  expect(back.center[1]).toBeCloseTo(view.center[1], 9)
  expect(back.zoom).toBeCloseTo(view.zoom, 9)
})

test('no city can be pushed off the map or stop zooming before the others', () => {
  const TALLINN: [number, number] = [24.75, 59.44]
  const far = linkView({ center: [100, 60], zoom: 3, bearing: 0, pitch: 0 }, BKK, TALLINN)
  expect(Math.abs(far.center[1])).toBeLessThanOrEqual(80)
  // Every pane's own floor is the same ground scale, and never wide enough to
  // repeat the world (zoom 2).
  for (const lat of [0, BKK[1], KRANJ[1], TALLINN[1]]) {
    const floor = zoomForScale(lat, WIDEST_MPP)
    expect(floor).toBeGreaterThanOrEqual(2)
    expect(metresPerPixel(lat, floor)).toBeCloseTo(WIDEST_MPP, 6)
  }
})

test('the shared scale is the closest-in city, never a wider one', () => {
  const mpp = finestScale([{ center: BKK, zoom: 12.4 }, { center: KRANJ, zoom: 14.9 }])
  expect(zoomForScale(KRANJ[1], mpp)).toBeCloseTo(14.9, 9)
  expect(zoomForScale(BKK[1], mpp)).toBeGreaterThan(15)
})
