import { expect, test, type Page } from '@playwright/test'

/** The two sources are far away and not ours: what is tested here is what the
 *  screen says when one of them answers and the other does not. */
const open = async (page: Page, green: 'all trees' | 'down') => {
  await page.route(/arcgisonline|cartocdn|gibs\.earthdata|elevation-tiles-prod/, (r) => r.abort())
  await page.route(/overturemaps/, (r) => r.abort())
  await page.goto('/?city=barcelona&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  const picture = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 260
    const x = c.getContext('2d')!; x.fillStyle = 'rgb(0,100,0)'; x.fillRect(0, 0, 260, 260)
    return c.toDataURL().split(',')[1]
  })
  await page.route(/planetarycomputer/, (r) => (green === 'down' ? r.abort()
    : r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(picture, 'base64') })))
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
}
const lens = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const values = (page: Page) => page.locator('.split-pane').first().locator('.split-pane-stat-value').allTextContents()

test('a source that does not answer is a dash, never a zero, and the other one still shows', async ({ page }) => {
  await open(page, 'all trees')
  await lens(page, 'Green').click()
  await expect.poll(() => values(page)).toEqual(['100%', '100%', '—', '0.0%'])
  await lens(page, 'Figure-ground').click()
  await expect.poll(() => values(page)).toEqual(['—', '—', '—', '100%'])
  await expect(page.locator('.split-pane-heights').first()).toHaveText(/No building outlines came back/)
})

test('nothing answers: the pane says so', async ({ page }) => {
  await open(page, 'down')
  await lens(page, 'Green').click()
  await expect.poll(() => values(page)).toEqual(['—', '—', '—', '—'])
  await expect(page.locator('.split-pane-heights').first()).toHaveText(/No land cover data came back/)
})

test('one way of looking at a time, and the city facts come back afterwards', async ({ page }) => {
  await open(page, 'all trees')
  const facts = page.locator('.split-pane').first().getByText('GDP/PC')
  await expect(facts).toBeVisible()
  await lens(page, 'Figure-ground').click()
  await expect(facts).toHaveCount(0)
  await lens(page, 'City image').click()
  await expect(lens(page, 'Figure-ground')).toHaveAttribute('aria-pressed', 'false')
  await lens(page, 'Green').click()
  await expect(lens(page, 'City image')).toHaveAttribute('aria-pressed', 'false')
  await lens(page, 'Green').click()
  await expect(facts).toBeVisible()
})

for (const width of [320, null]) test(`the measured square is clear of the numbers and the line, and nothing runs off the side${width ? ` at ${width} px` : ''}`, async ({ page }) => {
  if (width) await page.setViewportSize({ width, height: 640 })
  await open(page, 'all trees')
  await lens(page, 'Green').click()
  await expect.poll(async () => (await values(page))[0]).toBe('100%')
  const { dock, line, pane, wide } = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    return { dock: box('.split-pane-stats'), line: box('.split-pane-heights'), pane: box('.split-pane'), wide: document.documentElement.scrollWidth - innerWidth }
  })
  const half = Math.min(pane.width - 56, pane.height - 168) / 2, middle = pane.top + pane.height / 2
  expect(dock.bottom).toBeLessThanOrEqual(middle - half)
  expect(line.top).toBeGreaterThanOrEqual(middle + half)
  expect(wide).toBeLessThanOrEqual(0)
})

test('the line under a 3D map names the source that was drawn', async ({ page }) => {
  await open(page, 'down')
  const lines = await page.evaluate(async () => {
    const { coverageLine } = await import(/* @vite-ignore */ String('/src/lib/city-3d.ts'))
    const outlines = { solids: { type: 'FeatureCollection', features: [] }, coverage: { total: 1, height: 1, floors: 0, satellite: 0, unknown: 0, osmDate: '2026-12-16' } }
    const kranj = { id: 'kranj', name: 'Kranj' }
    return [coverageLine(kranj), coverageLine(kranj, outlines), coverageLine({ id: 'nowhere', name: 'Nowhere' }, null)]
  })
  expect(lines[0]).toContain('OpenStreetMap')
  expect(lines[1]).toMatch(/1 recorded, 0 unknown.*2 × 2 km\. Overture Maps/)
  expect(lines[2]).toContain('No buildings for Nowhere')
})
