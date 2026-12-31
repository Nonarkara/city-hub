import { expect, test, type Page } from '@playwright/test'

/** The street network and the stops are kept away: what is tested is the live
 *  figure, the minutes and what the screen says when a source is silent. */
/** How far the page's clock has been moved on. */
let ahead = 0
test.beforeEach(() => { ahead = 0 })
const open = async (page: Page, city: string, feed: () => string | null) => {
  await page.route(/arcgisonline|cartocdn|gibs\.earthdata|elevation-tiles-prod|overturemaps|planetarycomputer|openfreemap|data\/places/, (r) => r.abort())
  await page.route(/fleet-tallinn/, (r) => { const body = feed(); return body === null ? r.abort() : r.fulfill({ contentType: 'text/plain', headers: { 'access-control-allow-origin': '*', 'last-modified': new Date(Date.now() + ahead).toUTCString() }, body }) })
  await page.goto(`/?city=${city}&lens=esri-imagery`, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  await page.getByRole('button', { name: 'Movement', exact: true }).click()
}
const stat = (page: Page, n: number) => page.locator('.split-pane').first().locator('.split-pane-stat').nth(n)

test('vehicles in the square are counted, and their speed is measured from two readings', async ({ page }) => {
  let asked = 0
  // Six trams 60 m further north at each reading, and one far outside the square.
  await open(page, 'tallinn', () => {
    const lat = 59.437 + 0.00054 * asked++
    return [...Array.from({ length: 6 }, (_, i) => [24.7536 + i * 0.001, lat, 500 + i]), [24.9, 59.437, 600]]
      .map(([lng, y, id]) => `3,T6,${Math.round(lng * 1e6)},${Math.round(y * 1e6)},,137,${id},Z,21,Kopli`).join('\n')
  })
  await expect(stat(page, 3)).toHaveText(/Transit6reported now/i)
  // A speed needs a full minute of watching: move the clock on, not the test.
  ahead = 70_000
  await page.clock.setSystemTime(Date.now() + ahead)
  await expect(stat(page, 3)).toHaveText(/Transit6\d+ km\/h now/i, { timeout: 25_000 })
})

test('no feed, a silent feed and no streets each say so, and none is a zero', async ({ page }) => {
  await open(page, 'tallinn', () => null)
  await expect(stat(page, 3)).toHaveText(/Transit—feed not working/i)
  await expect(stat(page, 0)).toHaveText(/In 10 min—/i)
  await expect(stat(page, 2)).toHaveText(/Stops—/i)
  await expect(page.locator('.split-pane').nth(1).locator('.split-pane-stat').nth(3)).toHaveText(/Live—no open feed/i) // Kranj
  await expect(page.locator('.split-pane-heights').first()).toHaveText(/No street network came back.*Try again/)
})

test('the minutes move every map together, by hand or by walking', async ({ page }) => {
  await open(page, 'tallinn', () => null)
  const slider = page.getByRole('slider', { name: 'Minutes on foot' })
  // Pressing the step that says 5 gives 5, and so on along the ruler.
  for (const m of [1, 12, 5]) {
    const step = (await page.locator('.walk-ruler span').nth(m - 1).boundingBox())!
    await page.mouse.click(step.x + step.width / 2, step.y + step.height / 2)
    await expect(slider).toHaveValue(String(m))
  }
  await expect(page.locator('.walk-ruler [data-on="true"]')).toHaveCount(5)
  for (const pane of await page.locator('.split-pane').all()) await expect(pane.locator('.split-pane-stat').first()).toContainText(/In 5 min/i)
  await page.getByRole('button', { name: 'Walk', exact: true }).click()
  await expect(slider).toHaveValue('12', { timeout: 8000 })
  await page.getByRole('button', { name: 'Green', exact: true }).click()
  await expect(slider).toBeVisible() // the ground changed, the walk on it did not
  await page.getByRole('button', { name: 'Movement', exact: true }).click()
  await expect(slider).toHaveCount(0)
})

for (const width of [768, 820, 834, 1024, 1101, 1150, 1440]) test(`at ${width} px every view button can be pressed, in every view`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  await open(page, 'tallinn', () => null)
  for (const view of ['City image', 'Space syntax', 'Figure-ground', 'Green', 'Movement', 'Sun and shade']) {
    await page.getByRole('button', { name: view, exact: true }).click()
    for (const button of await page.locator('.city-image-nav button').all()) {
      const box = (await button.boundingBox())!
      expect(box.x + box.width, `${view}: ${await button.textContent()}`).toBeLessThanOrEqual(width)
    }
  }
})

for (const width of [320, 390, 430]) test(`on a phone ${width} px wide the controls take two rows and nothing runs off the side`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 })
  await open(page, 'tallinn', () => null)
  const { nav, slider, wide } = await page.evaluate(() => ({
    nav: document.querySelector('.city-image-nav')!.getBoundingClientRect().height,
    slider: document.querySelector('.walk-ruler')!.getBoundingClientRect().width,
    wide: document.documentElement.scrollWidth - innerWidth,
  }))
  expect(nav).toBeLessThanOrEqual(84)
  expect(slider).toBeGreaterThanOrEqual(90)
  expect(wide).toBeLessThanOrEqual(0)
})
