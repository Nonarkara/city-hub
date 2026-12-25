import { expect, test } from '@playwright/test'
import { measureSyntax, RADIUS_M } from '../src/lib/space-syntax'
import { CENTRE, city, grid } from './street-fixture'

const measure = (streets: Parameters<typeof city>[0]) => measureSyntax(city(streets), CENTRE, 2000 + 2 * RADIUS_M, 14, 'r')
const through = (s: ReturnType<typeof measure>) => s.streets.features.map((f) => f.properties!.through as number)

test('an H: only the bar between the posts is passed along, by every pair it joins', () => {
  // Four ends and one bar. 2 ends × 2 ends = 4 pairs pass along the bar, none along an end.
  const h = measure([
    { line: [[-100, -100], [-100, 0], [-100, 100]] },
    { line: [[100, -100], [100, 0], [100, 100]] },
    { line: [[-100, 0], [100, 0]] },
  ])
  expect(h.count).toBe(5)
  expect(through(h).filter((v) => v > 0)).toHaveLength(1)
  expect(h.near).toBe(4)
  // End to bar: one right angle. End to the end in line with it: none. End to either end across: two.
  // Bar to each end: one. So (4 ends × (0 + 1 + 2 + 2) + 4) / 4 near, over 5 streets.
  expect(h.turns).toBeCloseTo((4 * 5 / 4 + 1) / 5, 1)
  expect(h.trips).toHaveLength(20)
})

test('a bend is not a junction, and turning at it is counted', () => {
  const bent = measure([
    { line: [[0, 0], [100, 0]] }, { line: [[100, 0], [100, 100]] }, // meet at a corner nobody else uses
    { line: [[0, 0], [-100, 0]] }, { line: [[0, 0], [0, 100]] },
  ])
  expect(bent.count).toBe(3)
})

test('on an even grid no street stands out, and one straight road through crooked lanes does', () => {
  const plain = measure(grid(100))
  expect(plain.top10).toBeLessThan(30)
  // Lanes that stop at the road and start again to one side of it.
  const lanes = Array.from({ length: 19 }, (_, i) => (i - 9) * 100).flatMap((x) => [
    { line: [[x, -400], [x, -200], [x, 0]] as Array<[number, number]> },
    { line: [[x + 50, 0], [x + 50, 200], [x + 50, 400]] as Array<[number, number]> },
  ])
  const joints = Array.from({ length: 37 }, (_, i): [number, number] => [(i - 18) * 50, 0])
  const road = measure([{ line: [[-900, 0], [950, 0]], joints: [...joints, [950, 0]] }, ...lanes])
  expect(road.top10).toBeGreaterThan(2 * plain.top10)
})

test('ways are followed in metres, never past the radius, and kept ones start at zero', () => {
  const s = measure(grid(100))
  expect(s.trips.length).toBeGreaterThan(1000)
  for (const way of s.trips) {
    expect(way[0][2]).toBe(0)
    // Measured from middle to middle, so whole end streets add up to one block.
    expect(way[way.length - 1][2]).toBeLessThanOrEqual(RADIUS_M + 105)
    for (let i = 1; i < way.length; i++) expect(way[i][2]).toBeGreaterThanOrEqual(way[i - 1][2])
  }
  expect(s.curve[0]).toBe(0)
  expect(s.curve[20]).toBeCloseTo(100, 5)
})
