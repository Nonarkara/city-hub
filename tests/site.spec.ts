import { expect, test } from '@playwright/test'
import { CITIES } from '../src/config/cities'
import { packCity, siteCity, unpackCity } from '../src/lib/typed-cities'

test('a chosen square keeps its city, survives a link, and claims no city figures', () => {
  const city = CITIES[0]
  const a = siteCity(city, [100.55123, 13.7], CITIES)
  expect(a.id).toBe(`${city.id}.site.13.7000.100.5512`)
  expect(a.name).toBe(`${city.name} · site`)
  expect(a.hudClockLabel).toBe(`${city.hudClockLabel}·1`)
  expect(a.center).toEqual([100.5512, 13.7])
  expect(a.distinctiveness).toContain('A square you chose')
  expect(unpackCity(packCity(a))).toEqual(a)
  // A site of a site is another site of the same city, not a chain of names.
  const b = siteCity(a, [100.56, -33.9], [...CITIES, a])
  expect(b.id).toBe(`${city.id}.site.-33.9000.100.5600`)
  expect(b.name).toBe(`${city.name} · site 2`)
  expect(unpackCity(packCity(b))).not.toBeNull()
  // A link that brings only "site 2" must not yield a second "site 2".
  expect(siteCity(city, [100.6, 13.7], [...CITIES, b]).name).toBe(`${city.name} · site 3`)
})
