import { expect, test } from '@playwright/test'
import figures from '../src/data/slic-figures.json' with { type: 'json' }
import { measuresCsv } from '../src/lib/measures'
import { findSlic } from '../src/lib/slic-figures'

test('a reading that failed is blank in the table, never zero', () => {
  const csv = measuresCsv([{ id: 'a', name: 'A "town"', center: [100, 13] }], { a: { walk: null, green: { greenPct: 6.34, treePct: 0 } as never } }, '2026-12-27')
  expect(csv).toContain('"A ""town""","13","100","central 2 x 2 km","Green cover","6.3","% of area","ESA WorldCover 2021, 10 m","2026-12-27"')
  expect(csv).toContain('"Tree cover","0.0"')
  expect(csv).toContain('"Detour","","× straight line","no data"')
})

test('a city name cannot run as a spreadsheet formula, and coordinates stay numbers', () => {
  const csv = measuresCsv([{ id: 'a', name: '=HYPERLINK("x")', center: [-70, -33] }], {}, '2026-12-27')
  expect(csv).toContain(`"'=HYPERLINK(""x"")","-33","-70"`)
})

test('SLIC figures keep their level, and a namesake in another country gets none', () => {
  expect(findSlic(figures.cities as never, { name: 'Haifa', countryName: 'Israel' })?.safety[1]).toBe('national')
  expect(findSlic(figures.cities as never, { name: 'Bangkok', countryName: 'Thailand' })?.safety).toEqual([null, 'missing'])
  expect(findSlic(figures.cities as never, { name: 'Bangkok', countryName: 'Austria' })).toBeNull()
  expect(findSlic(figures.cities as never, { name: 'Bangkok' })).toBeNull()
  const csv = measuresCsv([{ id: 'k', name: 'Kranj', countryName: 'Slovenia', center: [14, 46] }], {}, '2026-12-27', figures as never)
  expect(csv).toContain('"not in SLIC","SLIC score","","of 100","no data"')
})

test('the CSV builds for every city SLIC lists, and Prague is found', () => {
  const all = figures.cities.map((c, i) => ({ id: String(i), name: c.name, countryName: c.country, center: [0, 0] as [number, number] }))
  expect(() => measuresCsv(all, {}, '2026-12-27', figures as never)).not.toThrow()
  expect(findSlic(figures.cities as never, { name: 'Prague', countryName: 'Czech Republic' })).not.toBeNull()
})
