import { queue } from '../src/data/city-form'
import { expect, test } from '@playwright/test'
import { assemble, runsInside, type TilePart } from '../src/data/whole-image'
import { doubledNames } from '../src/lib/place-names'
import { outOfOrder, STACK } from '../src/lib/layer-order'

const part = (p: Partial<TilePart>): TilePart => ({ lines: [], spots: [], ...p })

test('lines are measured inside the square only, and a line that comes back in starts again', () => {
  const inside = ([x]: [number, number]) => Math.abs(x) < 1
  expect(runsInside([[-0.5, 0], [0.5, 0], [3, 0], [0.4, 0], [0, 0]], inside)).toEqual([[[-0.5, 0], [0.5, 0]], [[0.4, 0], [0, 0]]])
  // 0.02° of latitude is 2,226 m; the square ends 2,000 m north, so what lies beyond is not counted.
  const line = Array.from({ length: 41 }, (_, i): [number, number] => [0, i * 0.001])
  expect(assemble([part({ lines: [{ kind: 'paths', name: 'A', line }] })], [0, 0]).amount.paths).toBeCloseTo(2, 1)
})

test('two of a kind side by side are one, the more important stays, and nobody is moved', () => {
  const { amount, collection } = assemble([part({ spots: [
    { kind: 'districts', name: 'small', at: [0.001, 0], rank: 2000 },
    { kind: 'districts', name: 'big', at: [0, 0], rank: 1 },
    { kind: 'landmarks', name: 'tower', at: [0.001, 0], rank: 5 },
    { kind: 'nodes', name: 'far away', at: [1, 1], rank: 1 },
  ] })], [0, 0])
  expect(amount).toMatchObject({ districts: 1, landmarks: 1, nodes: 0 })
  expect(collection.features.find((f) => f.properties?.kind === 'districts')).toMatchObject({ properties: { name: 'big' }, geometry: { coordinates: [0, 0] } })
})

test('layers are put in the one order, and left alone when they are in it', () => {
  expect(new Set(STACK).size).toBe(STACK.length)
  expect(outOfOrder(['photo', 'ly-form-sheet', 'ly-form-syntax', 'ly-city-3d', 'ly-place-names'])).toEqual([])
  expect(outOfOrder(['photo', 'ly-place-names', 'ly-form-syntax', 'ly-form-sheet'])).toEqual(['ly-form-sheet', 'ly-form-syntax', 'ly-place-names'])
})

test('one place mapped at two levels is lettered once; the same name far away keeps its own', () => {
  const at = (lng: number): [number, number] => [lng, 1.3]
  expect(doubledNames([
    { name: 'Newton', level: 'suburb', at: at(103.83) },
    { name: 'Newton', level: 'neighbourhood', at: at(103.84) },
    { name: 'Newton', level: 'neighbourhood', at: at(104.2) },
    { name: 'Dusit', level: 'quarter', at: at(100.5) },
  ])).toEqual(['neighbourhood|Newton'])
  expect(doubledNames([{ name: 'Newton', level: 'quarter', at: at(104.2) }, { name: 'Newton', level: 'suburb', at: at(103.8) }])).toEqual([])
})

test('downloads take turns: never more than the lanes, in order, and a failure frees its lane', async () => {
  const line = queue(2), order: number[] = []
  let now = 0, most = 0
  const job = (i: number) => line(async () => {
    order.push(i); most = Math.max(most, ++now)
    await new Promise((r) => setTimeout(r, 5))
    now--
    if (i === 1) throw new Error('no answer')
    return i
  })
  const got = await Promise.allSettled([0, 1, 2, 3, 4].map(job))
  expect(most).toBe(2)
  expect(order).toEqual([0, 1, 2, 3, 4])
  expect(got.map((g) => g.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled'])
  expect(await line(async () => 'free')).toBe('free')
})
