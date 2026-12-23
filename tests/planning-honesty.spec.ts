import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import { assessCity } from '../src/lib/city-model'
import { buildPlan } from '../src/lib/plan'
import { candidateToCityConfig } from '../src/lib/city-facts'

const city = CITIES.find((candidate) => candidate.id === 'bangkok')!

test('water and waste estimates scale with population without inventing capacity', () => {
  for (const millions of [1, 10]) {
    const assessment = assessCity({ ...city, populationMillions: millions })
    const water = assessment.systems.find((row) => row.id === 'water')!
    const waste = assessment.systems.find((row) => row.id === 'waste')!
    expect.soft(water.demand).toMatchObject({ value: 180_000_000 * millions, unit: 'L/day', basis: 'assumed' })
    expect.soft(waste.demand).toMatchObject({ value: 401_500 * millions, unit: 't/year generated', basis: 'assumed' })
    expect.soft(waste.estimatedCollection).toMatchObject({ value: 341_275 * millions, unit: 't/year collected', basis: 'assumed' })
    for (const row of [water, waste]) {
      expect.soft(row).toMatchObject({ capacity: null, utilisation: null, pressure: 'unknown' })
    }
    expect(assessment.ranked.map((row) => row.id)).not.toContain('water')
    expect(assessment.ranked.map((row) => row.id)).not.toContain('waste')
    const mean = assessment.ranked.reduce((sum, row) => sum + row.utilisation, 0) / assessment.ranked.length
    expect(assessment.meanUtilisation).toBeCloseTo(mean, 3)
    const plan = buildPlan(assessment)
    expect(plan.measurementDebt.join(' ')).toMatch(/Water:.*capacity/i)
    expect(plan.measurementDebt.join(' ')).toMatch(/Waste:.*capacity/i)
  }
})

test('missing population or a settlement-only count is not a municipal demand estimate', () => {
  for (const input of [{ ...city, populationMillions: 0 }, { ...city, populationSource: 'open-meteo' as const }]) {
    for (const row of assessCity(input).systems.filter((row) => row.id === 'water' || row.id === 'waste')) {
      expect(row).toMatchObject({ capacity: null, demand: null, utilisation: null })
    }
  }
})

test('a search result has no stress ranking from generic air or drainage assumptions', () => {
  const result = candidateToCityConfig({
    id: 'khatgal-mn', name: 'Khatgal', admin: null, country: 'Mongolia', countryCode: 'MN',
    center: [100.16, 50.44], bbox: null, population: 4000, timezone: null, elevationM: null,
    zoom: 12, sources: ['open-meteo'],
  })
  const assessment = assessCity(result)
  expect(assessment).toMatchObject({ ranked: [], shortlist: [], meanUtilisation: null })
  expect(buildPlan(assessment)).toMatchObject({
    steps: [], openingMove: 'Khatgal: not enough local data to rank planning needs.',
  })
})
