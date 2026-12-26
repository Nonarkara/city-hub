import { expect, test } from '@playwright/test'
import { measuresCsv } from '../src/lib/measures'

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
