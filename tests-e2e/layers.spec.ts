import { expect, test } from '@playwright/test'

test('space syntax measures the streets and people walk them, as a model and not a count', async ({ page }) => {
  test.setTimeout(150_000) // it downloads the streets: 15 s alone, over 45 s beside a full run
  await page.goto('/?city=kranj&over=syntax&cities=kranj,tallinn', { waitUntil: 'domcontentloaded' })
  const pane = page.locator('.split-pane').first()
  await expect(pane.locator('.split-pane-stat-value').first()).toHaveText(/^\d\d%$/, { timeout: 110_000 })
  await expect(pane.locator('.split-pane-heights')).toContainText('A model, not a count')
  const walkers = pane.locator('canvas.flow-traces')
  await expect(walkers).toHaveCount(1)
  const shot = () => walkers.evaluate((c: HTMLCanvasElement) => c.toDataURL())
  const first = await shot()
  await expect.poll(shot).not.toBe(first)
  await page.getByRole('button', { name: 'To', exact: true }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('flow')).toBe('to')
  await page.getByRole('button', { name: 'Space syntax', exact: true }).click()
  await expect(page.locator('canvas.flow-traces')).toHaveCount(0)
})

test('the whole city image does not wait for the slow map server', async ({ page }) => {
  await page.route('**/api/overpass', (r) => r.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto('/?city=kranj&over=image&cities=kranj,tallinn', { waitUntil: 'domcontentloaded' })
  const caption = page.locator('.city-image-caption').first()
  await expect(caption).toContainText(/[1-9]\d* km of paths, .*[1-9]\d* landmarks/, { timeout: 30_000 })
  // One element is measured by that server; without it the plain picture stays and says so.
  await page.getByRole('button', { name: 'Edges', exact: true }).click()
  await expect(caption).toContainText('The plain picture is drawn instead', { timeout: 30_000 })
})

test('weather over the single city says it is simulated on every screen, and the same words turn it off', async ({ page }) => {
  await page.goto('/?city=kranj&mode=cockpit', { waitUntil: 'domcontentloaded' })
  await page.locator('.topbar-basemap-btn').first().click()
  await page.getByRole('menuitemcheckbox', { name: 'Simulated snow' }).click()
  await expect(page.locator('canvas.weather-fx[data-weather="snow"]')).toHaveCount(1)
  const label = page.getByRole('button', { name: 'Simulated snow, not a reading. Turn off' })
  const box = (await label.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await label.click()
  await expect(page.locator('canvas.weather-fx')).toHaveCount(0)
})

test('a tablet on its side opens on the maps, with the diagrams one press away', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/?city=kranj', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  await expect(page.locator('.bento-rail')).toHaveCount(0)
  const maps = await page.evaluate(() => [...document.querySelectorAll('.split-pane')].reduce((sum, e) => { const r = e.getBoundingClientRect(), d = e.querySelector('.split-pane-stats')!.getBoundingClientRect(), c = e.querySelector('.split-pane-controls')!.getBoundingClientRect(); return sum + r.width * (r.height - d.height - c.height) }, 0) / (innerWidth * innerHeight))
  expect(maps).toBeGreaterThanOrEqual(0.6)
  await page.getByRole('button', { name: 'DIAGRAMS' }).click()
  await expect(page.locator('.bento-rail')).toBeVisible()
})

test('a layer on top never hides what is simulated or missing underneath', async ({ page }) => {
  await page.route(/overturemaps|data\/places/, (r) => r.abort())
  await page.goto('/?city=kranj&over=image&3d=1&wx=rain&cities=kranj,tallinn', { waitUntil: 'domcontentloaded' })
  const caption = page.locator('.city-image-caption').first()
  await expect(caption).toContainText('Simulated rain, not a reading.')
  await caption.getByRole('button', { name: /^Collapse/ }).click()
  await expect(caption.locator('.weather-note')).toBeVisible()
  await caption.getByRole('button', { name: /^Expand/ }).click()
  await page.getByRole('button', { name: 'Figure-ground', exact: true }).click()
  await expect(caption).toContainText('No building outlines came back.', { timeout: 20_000 })
  await expect(caption.getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.getByRole('button', { name: 'Space syntax', exact: true }).click()
  await expect(page.locator('.split-pane-heights').first()).toContainText('No building outlines came back.', { timeout: 20_000 })
})

test('one lost download does not lose the city', async ({ page }) => {
  test.setTimeout(120_000)
  let lost = 0
  await page.route(/data\/places/, (r) => r.abort()) // the live road is what is tried here
  await page.route(/buildings\.pmtiles/, (r) => (Number(/bytes=(\d+)/.exec(r.request().headers().range ?? '')?.[1] ?? 0) > 1e6 && lost++ < 1 ? r.abort() : r.continue()))
  await page.goto('/?city=kranj&view=figure&cities=kranj,tallinn', { waitUntil: 'domcontentloaded' })
  for (const i of [0, 1]) await expect(page.locator('.split-pane').nth(i).locator('.split-pane-stat-value').first()).toHaveText(/\d%/, { timeout: 40_000 })
  expect(lost).toBeGreaterThan(0)
})
