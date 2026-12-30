import { expect, test } from '@playwright/test'

// The cockpit header was 547px wide in a 390px phone: Research, the feed dot and
// More sat off screen, unreachable (audit 24 Dec 2026). Every header control
// must be on screen on narrow phones AND tablets (768–1024px, handoff 25 Dec 2026).
for (const width of [320, 390, 768, 820, 900, 1024]) test(`every header control is on screen at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 })
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  const bar = page.locator('header.topbar')
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  const exit = page.getByRole('button', { name: /EXIT|Close compare/ }).first()
  if (await exit.count()) await exit.click()
  await expect(page.locator('.split-compare')).toHaveCount(0)
  const fit = await bar.evaluate((h) => ({
    over: h.scrollWidth - h.clientWidth,
    off: [...h.querySelectorAll('button')].filter((b) => (b as HTMLElement).offsetParent && b.getBoundingClientRect().right > innerWidth + 1).map((b) => b.textContent),
  }))
  expect(fit).toEqual({ over: 0, off: [] })
  const name = bar.locator('.topbar-name')
  await expect(name).toHaveText("DR NON'S CITYHUB™")
  expect(await name.evaluate((n) => {
    const p = n.querySelector('.topbar-wordmark-prefix')!.getBoundingClientRect()
    const r = n.getBoundingClientRect()
    return p.width > 30 && r.width > 40 && r.left >= 0 && r.right <= innerWidth
  })).toBe(true)
  if (width < 768) {
    await expect(bar.locator('.topbar-city-btn')).toContainText('Bangkok')
  } else {
    await expect(bar.locator('.topbar-city-select-btn')).toContainText('Bangkok')
  }
})

test('secondary text is never the browser default black', async ({ page }) => {
  await page.goto('/?city=bangkok', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  const dim = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fg-dim').trim())
  expect(dim).not.toBe('')
})

// 30 Dec 2026: three download buttons pushed More off the compare header.
for (const width of [1280, 1440]) test(`every header control is on screen while comparing at ${width} px`, async ({ page, isMobile }) => {
  test.skip(isMobile, 'the desktop header')
  await page.setViewportSize({ width, height: 800 })
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  if (!await page.locator('.split-compare').count()) await page.getByRole('button', { name: 'Compare', exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Export ▾' })).toBeVisible()
  const off = await page.locator('header.topbar').evaluate((h) => [...h.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().right > innerWidth + 1).map((b) => b.textContent))
  expect(off).toEqual([])
})
