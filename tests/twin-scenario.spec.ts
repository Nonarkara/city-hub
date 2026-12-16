import { test, expect } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import { greenScenario, greenScenarioInputs } from '../src/lib/twin-scenario'

const city = CITIES.find((candidate) => candidate.id === 'bangkok')!

test('a city without area cannot run a land scenario, even for zero new hectares', () => {
  for (const hectares of [0, 10]) {
    expect(greenScenario({ ...city, area_km2: 0 }, hectares, 0)).toEqual({
      status: 'unavailable', reason: 'missing-area',
    })
  }
})

test('green scenario conserves area and accounts for population change', () => {
  const base = greenScenario(city, 0, 0)
  const more = greenScenario(city, 10, 20)
  if (base.status !== 'available' || more.status !== 'available') throw new Error('Expected available Bangkok scenarios')
  expect(base.scenarioM2PerPerson).toBeCloseTo(city.demographics!.greenSpaceM2PerPerson!)
  expect(more.addedM2).toBe(100_000)
  expect(more.scenarioPopulation).toBeCloseTo(city.populationMillions * 1e6 * 1.2)
  expect(more.scenarioM2PerPerson).toBeCloseTo((base.baselineM2PerPerson! * city.populationMillions * 1e6 + 100_000) / more.scenarioPopulation)
})

test('missing reference stays unknown and impossible inputs are rejected', () => {
  expect(greenScenario({ ...city, demographics: undefined }, 10, 0)).toMatchObject({
    status: 'available', scenarioM2PerPerson: null, baselineUnavailableReason: 'missing-green-space-baseline',
  })
  expect(() => greenScenario(city, Infinity, 0)).toThrow()
  expect(() => greenScenario(city, city.area_km2 * 100 + 1, 0)).toThrow()
  expect(() => greenScenario(city, 0, -100)).toThrow()
})

test('missing population and an incompatible scope do not yield per-resident results', () => {
  for (const populationMillions of [0, Infinity, NaN]) {
    expect(greenScenario({ ...city, populationMillions }, 0, 0)).toEqual({
      status: 'unavailable', reason: 'missing-population',
    })
  }
  expect(greenScenario({ ...city, populationSource: 'open-meteo' }, 0, 0)).toEqual({
    status: 'unavailable', reason: 'incompatible-boundary',
  })
})

test('small cities can use their remaining land, but not beyond it', () => {
  const small = { ...city, area_km2: 0.02, populationMillions: 0.001, demographics: { ...city.demographics!, greenSpaceM2PerPerson: 10 } }
  expect(greenScenarioInputs(small)).toMatchObject({ status: 'available', maxHectares: 1 })
  expect(greenScenario(small, 1, 0)).toMatchObject({
    status: 'available', boundaryCompatibility: 'unverified',
    addedM2: 10_000, scenarioM2PerPerson: 20, landSharePct: 50,
  })
  expect(() => greenScenario(small, 2, 0)).toThrow()
  expect(greenScenarioInputs({ ...small, area_km2: 0.01375 })).toMatchObject({
    status: 'available', maxHectares: 0.375,
  })
})
