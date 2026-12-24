import { expect, test } from '@playwright/test'

// The cockpit header was 547px wide in a 390px phone: Research, the feed dot and
// More sat off screen, unreachable (audit 24 Dec 2026). Every header control
// must be on screen at the narrowest phones, and the city name must be shown.
for (const width of [320, 390]) test(`every header control is on screen at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 })
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  const bar = page.locator('header.topbar')
  // In dev, Vite injects the CSS after load: measure once the map is up.
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  // A first visit opens Compare, whose header is already compact: leave it.
  const exit = page.getByRole('button', { name: /EXIT/ })
  if (await exit.count()) await exit.click()
  await expect(page.locator('.split-compare')).toHaveCount(0)
  const fit = await bar.evaluate((h) => ({
    over: h.scrollWidth - h.clientWidth,
    off: [...h.querySelectorAll('button')].filter((b) => (b as HTMLElement).offsetParent && b.getBoundingClientRect().right > innerWidth + 1).map((b) => b.textContent),
  }))
  expect(fit).toEqual({ over: 0, off: [] })
  await expect(bar.locator('.topbar-city-btn')).toContainText('Bangkok')
})

test('secondary text is never the browser default black', async ({ page }) => {
  await page.goto('/?city=bangkok', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  const dim = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fg-dim').trim())
  expect(dim).not.toBe('')
})
