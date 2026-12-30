import { expect, test } from '@playwright/test'
import { measureNeeds, needOf, reachedWithin, type NeedPlace } from '../src/data/city-needs'
import { measureWalk, minutesTo } from '../src/data/city-walk'
import { CENTRE, city, grid } from './street-fixture'

test('osm-pois categories map onto the daily-needs list', () => {
  expect(needOf('marketplace')).toBe('shop')
  expect(needOf('school')).toBe('school')
  expect(needOf('university')).toBe('school')
  expect(needOf('clinic')).toBe('clinic')
  expect(needOf('pharmacy')).toBe('clinic')
  expect(needOf('hospital')).toBe('hospital')
  expect(needOf('park')).toBe('park')
  expect(needOf('bus_stop')).toBe('stop')
  expect(needOf('embassy')).toBeNull()
})

test('a category with nothing mapped is none mapped, never 0 min', () => {
  const readings = measureNeeds([], null)
  expect(readings.every((r) => r.mapped === 0 && r.minutes === null)).toBe(true)
  expect(reachedWithin(readings, 5)).toEqual({ n: 0, k: 6 })
})

test('walking minutes follow the streets, and a nearer shop wins', () => {
  const walk = measureWalk(city(grid(50)), CENTRE, 'r')
  const at = (east: number, south: number): [number, number] => {
    const wide = Math.cos((CENTRE[1] * Math.PI) / 180)
    return [CENTRE[0] + east / (111_320 * wide), CENTRE[1] - south / 111_320]
  }
  const near = minutesTo(walk, ...at(80, 0))
  const far = minutesTo(walk, ...at(400, 0))
  expect(near).not.toBeNull()
  expect(far).not.toBeNull()
  expect(near!).toBeLessThan(far!)
  expect(near!).toBeGreaterThan(0)
  const places: NeedPlace[] = [
    { id: 'shop', ...{ lng: at(400, 0)[0], lat: at(400, 0)[1] }, name: 'far' },
    { id: 'shop', ...{ lng: at(80, 0)[0], lat: at(80, 0)[1] }, name: 'near' },
  ]
  const shop = measureNeeds(places, walk).find((r) => r.id === 'shop')!
  expect(shop.mapped).toBe(2)
  expect(shop.name).toBe('near')
  expect(shop.minutes).toBeCloseTo(near!, 5)
  expect(measureNeeds(places, walk).find((r) => r.id === 'hospital')).toMatchObject({ mapped: 0, minutes: null })
})
