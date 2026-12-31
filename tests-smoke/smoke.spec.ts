import { expect, test, type Page } from '@playwright/test'

/** Every server that is not ours and that a listed city used to wait for. With all
 *  of them refused the maps must still draw, so this never fails for their sake. */
const OUTSIDE = /overturemaps|planetarycomputer|openfreemap|overpass|open-meteo|arcgisonline|cartocdn|gibs\.earthdata|elevation-tiles-prod/
const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on('pageerror', (e) => list.push(e.message))
  await page.route(OUTSIDE, (r) => r.abort())
})
test.afterEach(({ page }) => { expect(errors.get(page)).toEqual([]) })

/** The first map as 64 × 64 greys: what is on the canvas, not what the page says. */
const picture = (page: Page) => page.locator('.split-pane canvas.maplibregl-canvas').first().evaluate((map: HTMLCanvasElement) => {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d')!; x.drawImage(map, 0, 0, 64, 64)
  return Array.from({ length: 4096 }, (_, i) => x.getImageData(i % 64, Math.floor(i / 64), 1, 1).data[1])
})
const changed = (a: number[], b: number[]) => a.filter((v, i) => Math.abs(v - b[i]) > 12).length / a.length

const LAYERS = [
  { name: 'figure', query: 'view=figure', says: /^\d+%$/ },
  { name: 'green', query: 'view=green', says: /^\d+%$/ },
  { name: 'shade', query: 'view=shade&h=9', says: /\d%$/, stat: 3 }, // how many heights are known; the shade itself may honestly be a dash
  { name: 'walking', query: 'view=figure&over=move', says: /^\d+%$/ },
  { name: 'space syntax', query: 'view=figure&over=syntax', says: /^\d+%$/ },
]
for (const { name, query, says, stat = 0 } of LAYERS) test(`${name} draws with every outside server down`, async ({ page }) => {
  await page.goto('/?mode=compare&city=kranj&cities=kranj,tallinn', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  const empty = await picture(page)
  await page.goto(`/?mode=compare&city=kranj&cities=kranj,tallinn&${query}`, { waitUntil: 'domcontentloaded' })
  for (const i of [0, 1]) await expect(page.locator('.split-pane').nth(i).locator('.split-pane-stat-value').nth(stat)).toHaveText(says, { timeout: 20_000 })
  await expect.poll(async () => changed(empty, await picture(page)), { timeout: 20_000 }).toBeGreaterThan(0.05)
})

test('a dwelling cluster stands beside a city: own square, no rank, 2 km once streets go on top', async ({ page }) => {
  const heads = page.locator('.split-pane-city'), brief = page.locator('.bento-summary-tile')
  await page.goto('/?mode=compare&cities=shanghai-lilong,barcelona&view=figure', { waitUntil: 'domcontentloaded' })
  for (const i of [0, 1]) await expect(page.locator('.split-pane').nth(i).locator('.split-pane-stat-value').first()).toHaveText(/^\d+%$/, { timeout: 20_000 })
  await expect(heads.nth(0)).toContainText('500 × 500 m')
  await expect(heads.nth(0)).not.toContainText('rank among')
  await expect(heads.nth(1)).toContainText('rank among 20 cities')
  await expect(brief).toContainText('Not ranked')
  await page.getByRole('button', { name: 'Space syntax', exact: true }).click()
  await expect(heads.nth(0)).toContainText('2 × 2 km', { timeout: 20_000 })
  await expect(brief).not.toContainText('Not ranked')
  // Moved while the streets are on top, it is still a 500 m place underneath.
  const box = (await page.locator('.split-pane').first().boundingBox())!
  await page.mouse.move(box.x + 250, box.y + 400)
  await page.mouse.down()
  await page.mouse.move(box.x + 420, box.y + 400, { steps: 8 })
  await page.waitForTimeout(200)
  await page.mouse.up()
  await page.locator('.split-pane').first().getByRole('button', { name: 'Measure here' }).click()
  await page.getByRole('button', { name: 'Space syntax', exact: true }).click()
  await expect(heads.nth(0)).toContainText('chosen 500 × 500 m')
  await expect.poll(() => decodeURIComponent(page.url())).toContain('~500')
})

test('the image of the city draws with every outside server down', async ({ page }) => {
  await page.goto('/?mode=compare&city=kranj&cities=kranj,tallinn&over=image', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.city-image-caption').first()).toContainText(/[1-9]\d* km of paths, .*[1-9]\d* landmarks/, { timeout: 20_000 })
})

test('the embed opens on its figures', async ({ page }) => {
  await page.goto('/embed?at=46.23896,14.355521&name=Kranj&view=figure')
  await expect(page.locator('.split-pane-stat').first()).toHaveText(/\d%/, { timeout: 20_000 })
})

test('on a phone the maps open and nothing hangs over the side', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?mode=compare&city=kranj&cities=kranj,tallinn&view=figure', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.split-pane-stat-value').first()).toHaveText(/^\d+%$/, { timeout: 20_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('prepared contours and CAD export work with every outside server down', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/?mode=compare&city=bangkok&cities=bangkok,kranj&view=figure', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.split-pane-stat-value').first()).toHaveText(/^\d+%$/, { timeout: 20_000 })
  await page.getByRole('button', { name: 'Contours' }).click()
  await expect(page.locator('.split-pane-heights').first()).toContainText(/elevation data, not a survey|ข้อมูลความสูง/, { timeout: 20_000 })
  const exportBtn = page.getByRole('button', { name: /Export/ })
  if (await exportBtn.count()) await exportBtn.first().click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CAD (DXF)' }).click()
  await expect(page.locator('.cad-panel')).toBeVisible()
  await page.locator('.cad-panel').getByRole('button', { name: 'Download' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/cityhub-bangkok-kranj-cad\.zip/)
})

test('weather is not asked for while no map shows it', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => { if (/api\.open-meteo/.test(r.url())) asked.push(r.url()) })
  await page.goto('/?mode=compare&city=prague&cities=prague,warsaw,riga&view=figure', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.split-pane-stat-value').first()).toHaveText(/^\d+%$/, { timeout: 20_000 })
  await page.waitForTimeout(1500)
  expect(asked.filter((u) => /latitude=(50\.08|52\.23|56\.94)/.test(u))).toEqual([])
})
