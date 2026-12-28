import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import { MEASURES, measuresCsv } from '../src/lib/measures'
import places from '../src/data/places.json' with { type: 'json' }
import walks from '../public/data/walk.json' with { type: 'json' }
import { POPULATION, median, placeText, rankCorrelation, rankIn, rankOf, spread } from '../src/lib/population'

// The population is a snapshot. Adding a city to src/config/cities.ts without
// re-measuring fails here on purpose: run `npm run bake:measures`, which
// measures every city in a browser with the app's own measurers.
test('the population is the registry: a new city has to be measured before it is compared', () => {
  expect(POPULATION.cities.map((c) => c.id).sort()).toEqual(CITIES.map((c) => c.id).sort())
  expect(POPULATION.bakedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  expect(POPULATION.releases.length).toBeGreaterThan(0)
})

test('a baked reading is a finite number or nothing, and every measure is present', () => {
  for (const city of POPULATION.cities) {
    for (const m of MEASURES) {
      const v = city.values[m.id]
      expect(v === null || (typeof v === 'number' && Number.isFinite(v)), `${city.id}/${m.id} is ${v}`).toBe(true)
    }
  }
})

test('the highest reading is first, equal readings share a place, and the count says whether it is in the list', () => {
  expect(rankIn([1, 5, 9], 9)).toEqual({ rank: 1, of: 3 })
  expect(rankIn([1, 5, 9], 5)).toEqual({ rank: 2, of: 3 })
  expect(rankIn([5, 5, 9], 5)).toEqual({ rank: 2, of: 3 })
  expect(rankIn([1, 5, 9], 12, false)).toEqual({ rank: 1, of: 4 })
  expect(rankIn([1, 5, 9], null)).toBeNull()
})

test('a registry city is ranked against the other nineteen, not against a copy of itself', () => {
  const bangkok = POPULATION.cities.find((c) => c.id === 'bangkok')!
  const others = spread('built').filter((r) => r.id !== 'bangkok')
  expect(rankOf('built', bangkok.values.built, 'bangkok')).toEqual({ rank: others.filter((r) => r.value > bangkok.values.built!).length + 1, of: 20 })
  // A city that is not in the bake is the twenty-first, and a reading nobody has is not ranked at all.
  expect(rankOf('built', 99)).toEqual({ rank: 1, of: 21 })
  expect(rankOf('built', null)).toBeNull()
})

test('cities whose ranges overlap are not ranked against each other', () => {
  const three = [{ value: 70, low: 68, high: 72 }, { value: 60, low: 55, high: 66 }, { value: 30, low: 28, high: 33 }]
  expect(rankIn(three, 62, false, [57, 65])).toEqual({ rank: 2, to: 3, of: 4 })
  expect(rankIn(three, 20, false, [18, 22])).toEqual({ rank: 4, of: 4 })
  expect(placeText({ rank: 2, to: 3, of: 4 })).toBe('2–3')
  // On the real cities: whoever is placed strictly above has a range strictly above.
  for (const a of spread('reach')) {
    expect(a.low! <= a.value && a.value <= a.high!, a.id).toBe(true)
    const p = rankOf('reach', a.value, a.id, [a.low!, a.high!])!
    expect((p.to ?? p.rank) - p.rank).toBe(spread('reach').filter((b) => b.id !== a.id && b.low! <= a.high! && b.high! >= a.low!).length)
  }
})

test('one city, one answer: the map, the ranking and the published file agree on centre and walk', () => {
  for (const city of CITIES) {
    const named = places.find((p) => p.hub === city.id)!, baked = POPULATION.cities.find((c) => c.id === city.id)!, out = walks.places.find((p) => p.hub === city.id)!
    expect([named.lng, named.lat], city.id).toEqual(city.center)
    expect(baked.center, city.id).toEqual(city.center)
    expect([out.lng, out.lat], city.id).toEqual(city.center)
    expect(Math.abs(baked.values.reach! - out.reach[10]), city.id).toBeLessThanOrEqual(0.1)
    expect(Math.abs(baked.values.detour! - out.detour!), city.id).toBeLessThanOrEqual(0.002)
  }
})

test('the published file holds every named place once, each with a map record behind it', () => {
  expect(walks.places.map((p) => p.osm + p.lat)).toEqual(places.map((p) => p.osm + p.lat))
  for (const key of ['hub', 'slic', 'sciti'] as const) {
    const ids = places.flatMap((p) => (key in p ? [(p as Record<string, unknown>)[key]] : []))
    expect(new Set(ids).size).toBe(ids.length)
  }
  for (const p of walks.places) {
    expect(p.osm, p.place).toMatch(/^(node|way|relation)\/\d+$/)
    expect(p.reach.length === 13 && p.reach.every((v, t) => p.reachLow[t] <= v && v <= p.reachHigh[t] && v <= 100), p.place).toBe(true)
    expect(p.detour === null || p.detour >= 1, p.place).toBe(true)
    expect(p.starts, p.place).toBeGreaterThan(0)
  }
})

test('the median of an even population is the mean of the middle two', () => {
  expect(median([1, 2, 3, 4])).toBe(2.5)
  expect(median([3, 1, 2])).toBe(2)
  expect(median([])).toBeNull()
})

test('rank correlation is 1 when the orders agree, -1 when they are reversed, and nothing when there are too few cities', () => {
  expect(rankCorrelation('built', 'built')!.rho).toBeCloseTo(1, 5)
  expect(rankCorrelation('built', 'green')!.rho).toBeLessThan(0) // the densest centres carry the least green
  expect(rankCorrelation('built', 'reach')!.n).toBe(20)
  expect(rankCorrelation('built', 'no-such-measure')).toBeNull()
})

test('the CSV carries where a reading sits, and leaves it blank when there is no reading', () => {
  const csv = measuresCsv([{ id: 'kranj', name: 'Kranj', countryName: 'Slovenia', center: [14.3556, 46.2389] }], { kranj: { green: { greenPct: 34.5725, treePct: 28.615 } as never, walk: null } }, '2026-12-27')
  const [header] = csv.split('\n')
  expect(header).toContain('"rank_from","rank_to","of","population_median","population","range_low","range_high"')
  const green = csv.split('\n').find((line) => line.includes('"Green cover"'))!.split('","')
  expect(green.at(-6)).toBe('3') // behind Canberra and Kuching, which are greener
  expect(green.at(-5)).toBe('20')
  expect(green.at(-4)).toMatch(/^\d+\.\d$/) // the population median, at the measure's own precision
  expect(csv).toContain('"Detour","","× straight line","no data","2026-12-27","","",') // no reading, no place
})
