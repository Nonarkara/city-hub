import { expect, test } from '@playwright/test'
import { heightBand, heightBandCounts } from '../src/lib/height-bands'

test('a missing height is its own class, never a guessed band', () => {
  expect(heightBand(undefined)).toBe('none')
  expect(heightBand(null)).toBe('none')
  expect(heightBand(0)).toBe('none')
  expect(heightBand(-3)).toBe('none')
  expect(heightBand(7.9)).toBe('low')
  expect(heightBand(8)).toBe('mid')
  expect(heightBand(16)).toBe('high')
  expect(heightBand(32)).toBe('tower')
})

test('the unknown count is the buildings with no height on record', () => {
  const counts = heightBandCounts([
    { properties: { h: 6 } },
    { properties: { h: 12 } },
    { properties: {} },
    { properties: { h: null } },
    { properties: { h: 40 } },
  ])
  expect(counts).toEqual({ none: 2, low: 1, mid: 1, high: 0, tower: 1 })
})
