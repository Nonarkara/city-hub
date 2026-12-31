import { expect, test } from '@playwright/test'
import {
  chooseInterval, clipLine, contoursForSquare, decodeTerrarium, marchingSquares, mosaicTiles,
  type Elev, type TerrainGrid,
} from '../src/lib/terrain-contours'

test('Terrarium decoding handles negative, zero and positive values', () => {
  expect(decodeTerrarium(128, 0, 0)).toBe(0)
  expect(decodeTerrarium(128, 10, 0)).toBe(10)
  expect(decodeTerrarium(127, 246, 0)).toBe(-10)
  expect(decodeTerrarium(128, 0, 128)).toBe(0.5)
})

function plane(width: number, height: number, zAt: (x: number, y: number) => Elev): TerrainGrid {
  const elevations: Elev[] = []
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) elevations.push(zAt(x, y))
  return { width, height, west: 0, south: 0, east: 1, north: 1, elevations }
}

test('a synthetic sloping plane produces contours at the expected positions', () => {
  const grid = plane(11, 11, (x) => x * 10)
  const lines = marchingSquares(grid, 50)
  expect(lines.length).toBeGreaterThan(0)
  for (const line of lines) for (const [lng] of line) expect(lng).toBeGreaterThan(0.4)
  for (const line of lines) for (const [lng] of line) expect(lng).toBeLessThan(0.6)
})

test('a flat grid produces none', () => {
  const grid = plane(8, 8, () => 12)
  const result = contoursForSquare(grid, 0, 0, 1, 1)
  expect(result.lines).toEqual([])
  expect(result.empty).toBe('flat')
  expect(result.min).toBe(12)
  expect(result.max).toBe(12)
})

test('missing tiles leave gaps and never become elevation 0', () => {
  const tiles = new Map<string, { elevations: Elev[]; width: number; height: number }>()
  const left: Elev[] = Array.from({ length: 256 * 256 }, (_, i) => (i % 256) * 0.1)
  tiles.set('0/0', { elevations: left, width: 256, height: 256 })
  const grid = mosaicTiles(tiles, -180, 85, -179, 85.2, 1)
  expect(grid.elevations.some((v) => v == null)).toBe(true)
  expect(grid.elevations.includes(0) && grid.elevations.filter((v) => v === 0).length === grid.elevations.filter((v) => v == null).length).toBeFalsy()
  const result = contoursForSquare(grid, grid.west, grid.south, grid.east, grid.north)
  expect(result.coverage).toBeLessThan(1)
  expect(result.partial).toBe(true)
})

test('tile seams are continuous', () => {
  const mk = (ox: number): Elev[] => Array.from({ length: 256 * 256 }, (_, i) => ox + (i % 256) * 0.05)
  const tiles = new Map([
    ['0/0', { elevations: mk(0), width: 256, height: 256 }],
    ['1/0', { elevations: mk(256 * 0.05), width: 256, height: 256 }],
  ])
  const grid = mosaicTiles(tiles, -180, 0, 0, 80, 1)
  expect(grid.width).toBe(512)
  const seamX = 256
  for (let y = 10; y < 20; y++) {
    const a = grid.elevations[y * grid.width + seamX - 1]
    const b = grid.elevations[y * grid.width + seamX]
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(Math.abs((b as number) - (a as number))).toBeCloseTo(0.05, 5)
  }
})

test('contours are clipped to the square', () => {
  const line: Array<[number, number]> = [[-1, 0.5], [2, 0.5]]
  const clipped = clipLine(line, 0, 0, 1, 1)
  expect(clipped.length).toBe(1)
  expect(clipped[0][0][0]).toBeCloseTo(0, 5)
  expect(clipped[0][clipped[0].length - 1][0]).toBeCloseTo(1, 5)
})

test('interval is the smallest step that keeps about 20 levels', () => {
  expect(chooseInterval(0, 15)).toBe(1)
  expect(chooseInterval(0, 80)).toBe(5)
  expect(chooseInterval(10, 12)).toBe(1)
})

test('zero and negative elevations stay valid', () => {
  const grid = plane(9, 9, (_x, y) => y - 4)
  const result = contoursForSquare(grid, 0, 0, 1, 1)
  expect(result.min).toBe(-4)
  expect(result.lines.some((l) => l.elevation === 0)).toBe(true)
  expect(result.lines.some((l) => (l.elevation ?? 1) < 0)).toBe(true)
})
