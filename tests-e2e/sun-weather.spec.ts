import { expect, test, type Page } from '@playwright/test'

/** Share of the first screen where nothing at least 60% opaque lies on a map. */
const mapShare = (page: Page) => page.evaluate(() => {
  let map = 0, n = 0
  for (let y = 4; y < innerHeight; y += 8) for (let x = 4; x < innerWidth; x += 8) {
    n++
    for (const e of document.elementsFromPoint(x, y)) {
      if (e.classList.contains('maplibregl-canvas')) { map++; break }
      if (e.closest('.split-pane-stats')) break // its ground is a gradient, not a colour
      const m = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)
      if (m && (m[3] === undefined ? 1 : +m[3]) >= 0.6) break
    }
  }
  return map / n
})

// Audit 26 Dec 2026: Compare on an upright tablet left the maps 52.8%.
for (const [name, query] of [['satellite', ''], ['sun', '&view=shade'], ['3D in a storm', '&3d=1&wx=storm']]) test(`Compare gives the maps 60% of an upright tablet: ${name}`, async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  // The longest words the numbers can carry: a feed that gives nothing.
  await page.route(/air-quality/, (r) => r.abort())
  await page.goto(`/?city=bangkok${query}`, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  await expect(page.locator('.bento-rail')).toBeVisible()
  // The credits stand open for a few seconds first, as their licences ask.
  await expect.poll(() => mapShare(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(0.6)
})

test('weather is offered in 3D only, says it is simulated, and leaves with 3D', async ({ page }) => {
  await page.goto('/?city=kranj', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  const pick = page.getByLabel('Weather over the 3D view'), tilt = page.getByRole('button', { name: '3D', exact: true })
  await expect(pick).toHaveCount(0)
  await tilt.click()
  await pick.selectOption('snow')
  const panes = await page.locator('.split-pane').count()
  await expect(page.locator('canvas.weather-fx[data-weather="snow"]')).toHaveCount(panes)
  await expect(page.locator('.weather-note').first()).toContainText('Simulated snow, not a reading.')
  const lit = () => page.locator('canvas.weather-fx').first().evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 3; i < d.length; i += 4) if (d[i] > 120) sum += i % 9973
    return sum
  })
  const first = await lit()
  expect(first).toBeGreaterThan(0)
  await expect.poll(lit).not.toBe(first) // it falls
  await pick.selectOption('storm')
  await expect(page.locator('canvas.weather-fx[data-weather="storm"]')).toHaveCount(panes)
  await expect(page.locator('canvas.weather-fx[data-weather="snow"]')).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('wx')).toBe('storm')
  await tilt.click()
  await expect(page.locator('canvas.weather-fx')).toHaveCount(0)
})

test('with reduced motion the weather is a still picture', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?city=kranj&3d=1&wx=storm', { waitUntil: 'domcontentloaded' })
  const fx = page.locator('canvas.weather-fx').first()
  await expect(fx).toBeAttached()
  const shot = () => fx.evaluate((c: HTMLCanvasElement) => c.toDataURL())
  await expect.poll(async () => { const a = await shot(); await page.waitForTimeout(400); return a === await shot() }, { timeout: 20_000 }).toBe(true)
})

test('the Sun lens moves every city to the chosen hour', async ({ page }) => {
  await page.goto('/?city=bangkok&cities=bangkok,warsaw', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Sun and shade' }).click()
  const hour = page.getByRole('slider', { name: 'Hour of the day' })
  await hour.fill('12')
  await expect(page.locator('.split-pane-city small').first()).toContainText('12:00 there')
  await expect(page.locator('.split-pane-city small').nth(1)).toContainText('12:00 there')
  expect(new URL(page.url()).searchParams.get('hour')).toBe('12')
})
