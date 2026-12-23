import { expect, test } from '@playwright/test'
import { reportsToGeoJSON } from '../src/lib/traffy-points'

const report = (over: Record<string, unknown>) => ({
  ticket_id: '2026-TEST01', state: 'รอรับเรื่อง', coords: ['100.58176', '13.73173'],
  address: 'แขวงคลองตันเหนือ เขตวัฒนา กรุงเทพมหานคร', description: 'น้ำท่วม\nหน้าบ้าน', timestamp: '2026-12-23 14:00:53+00', ...over,
})

test('a report becomes a pin where it says it is, in the district its address names', () => {
  const [f] = reportsToGeoJSON([report({})]).features
  expect(f.geometry).toEqual({ type: 'Point', coordinates: [100.58176, 13.73173] })
  expect(f.properties).toMatchObject({ district: 'วัฒนา', state: 'รอรับเรื่อง', type: 'น้ำท่วม หน้าบ้าน' })
})

test('no pin without a real Bangkok position', () => {
  const bad = [undefined, null, [], ['0', '0'], ['', ''], ['x', '13.7'], ['98.3', '7.9']]
  expect(reportsToGeoJSON(bad.map((coords) => report({ coords }))).features).toEqual([])
})
