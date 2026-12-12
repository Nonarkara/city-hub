import type { CityConfig } from '../config/cities'

export function greenScenarioInputs(city: CityConfig) {
  const areaM2 = city.area_km2 * 1e6
  const population = city.populationMillions * 1e6
  if (!Number.isFinite(areaM2) || areaM2 <= 0) {
    return { status: 'unavailable', reason: 'missing-area' } as const
  }
  if (!Number.isFinite(population * 2) || population < 1) {
    return { status: 'unavailable', reason: 'missing-population' } as const
  }
  const baseline = city.demographics?.greenSpaceM2PerPerson
  const baselineM2PerPerson = baseline != null && Number.isFinite(baseline) && baseline >= 0 ? baseline : null
  const existingM2 = baselineM2PerPerson === null ? 0 : baselineM2PerPerson * population
  if (city.populationSource === 'open-meteo' || existingM2 > areaM2) {
    return { status: 'unavailable', reason: 'incompatible-boundary' } as const
  }
  return { status: 'available', areaM2, population, baselineM2PerPerson, existingM2, maxHectares: (areaM2 - existingM2) / 10_000 } as const
}

/** Land accounting only: no inferred cooling, health, income or accessibility effect. */
export function greenScenario(city: CityConfig, addedHectares: number, populationChangePct: number) {
  const inputs = greenScenarioInputs(city)
  if (inputs.status === 'unavailable') return inputs
  if (!Number.isFinite(addedHectares) || addedHectares < 0 || addedHectares > inputs.maxHectares) {
    throw new Error('Existing and added green area must fit inside the city boundary')
  }
  if (!Number.isFinite(populationChangePct) || populationChangePct < -50 || populationChangePct > 100) {
    throw new Error('Population change must be between -50% and 100%')
  }
  const scenarioPopulation = inputs.population * (1 + populationChangePct / 100)
  const addedM2 = addedHectares * 10_000
  return {
    status: 'available' as const,
    boundaryCompatibility: 'unverified' as const,
    baselineM2PerPerson: inputs.baselineM2PerPerson,
    baselineUnavailableReason: inputs.baselineM2PerPerson === null ? 'missing-green-space-baseline' as const : null,
    scenarioPopulation,
    addedM2,
    addedM2PerPerson: addedM2 / scenarioPopulation,
    scenarioM2PerPerson: inputs.baselineM2PerPerson === null ? null : (inputs.existingM2 + addedM2) / scenarioPopulation,
    landSharePct: (addedM2 / inputs.areaM2) * 100,
  }
}
