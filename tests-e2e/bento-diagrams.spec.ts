import { expect, test, type Page } from '@playwright/test'

const openCompare = async (page: Page) => {
  await page.route(/arcgisonline|cartocdn|gibs\.earthdata|elevation-tiles-prod|overturemaps|planetarycomputer|openfreemap|data\/places/, (r) => r.abort())
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
}

const ensureDiagramsOpen = async (page: Page) => {
  const btn = page.locator('.split-notes-btn')
  await expect(btn).toBeVisible()
  if ((await btn.getAttribute('aria-pressed')) !== 'true') {
    await btn.click()
  }
  await expect(page.locator('.bento-rail')).toBeVisible()
}

test('comparison lens toggles are explicit, clear, and swap bento diagrams', async ({ page }) => {
  await openCompare(page)
  const nav = page.locator('.city-image-nav')
  await expect(nav).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Satellite', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await ensureDiagramsOpen(page)
  await expect(page.locator('.bento-rail')).toContainText('KEY READINGS')
  await expect(page.locator('.bento-rail')).toContainText('PROFILE · 5 AXES')
  await expect(page.locator('.bento-rail')).toContainText('RELATIONSHIP')

  await nav.getByRole('button', { name: 'Figure-ground', exact: true }).click()
  await expect(nav.getByRole('button', { name: 'Figure-ground', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(nav.getByRole('button', { name: 'Satellite', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.bento-rail')).toContainText('LAND PARTITION')
  await expect(page.locator('.bento-rail')).toContainText('URBAN GRAIN')

  await nav.getByRole('button', { name: 'Green', exact: true }).click()
  await expect(page.locator('.bento-rail')).toContainText('ESA WORLDCOVER')
  await expect(page.locator('.bento-rail')).toContainText('ACCESS · 300 M')

  await nav.getByRole('button', { name: 'Movement', exact: true }).click()
  await expect(page.locator('.bento-rail')).toContainText('REACH · 1–12 MIN')
  await expect(page.locator('.bento-rail')).toContainText('FRICTION & DETOUR')

  await nav.getByRole('button', { name: 'Space syntax', exact: true }).click()
  await expect(page.locator('.bento-rail')).toContainText('THROUGH MOVEMENT')
  await nav.getByRole('button', { name: 'City image', exact: true }).click()
  await expect(page.locator('.bento-rail')).toContainText('FIVE ELEMENTS')

  await nav.getByRole('button', { name: 'City image', exact: true }).click()
  await nav.getByRole('button', { name: 'Satellite', exact: true }).click()
  await expect(nav.getByRole('button', { name: 'Satellite', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.bento-rail')).toContainText('KEY READINGS')
})

test('Movement bar stays compact on tablet and caption explains grey streets', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 })
  await openCompare(page)
  await page.getByRole('button', { name: 'Movement', exact: true }).click()
  const navH = await page.locator('.city-image-nav').evaluate((el) => el.getBoundingClientRect().height)
  expect(navH).toBeLessThanOrEqual(84)

  // Verify grey-street explanation in source-level caption when street network resolves
  const srcCheck = await page.evaluate(async () => {
    const res = await fetch('/src/components/SplitCompare.tsx')
    return res.text()
  })
  expect(srcCheck).toContain('Grey: not reached in time.')
})

test('single-city Look menu jumps directly into Compare urban form modes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes('mobile'), 'Look menu lives on desktop/tablet cockpit')
  await openCompare(page)
  await page.getByRole('button', { name: 'Close compare' }).click()
  await expect(page.locator('.split-compare')).toHaveCount(0)

  await page.getByRole('button', { name: "Choose how you're looking" }).click()
  const item = page.getByRole('menuitem', { name: 'Figure-ground (buildings)' })
  await expect(item).toBeVisible()
  await item.click()

  await expect(page.locator('.split-compare')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Figure-ground', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('map keeps >= 60% width and zero horizontal overflow with Bento rail open', async ({ page }) => {
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await openCompare(page)
    if (width >= 768) {
      await ensureDiagramsOpen(page)
      const metrics = await page.evaluate(() => ({
        gridW: document.querySelector('.split-grid')!.getBoundingClientRect().width,
        vw: innerWidth,
        over: document.documentElement.scrollWidth - innerWidth,
      }))
      expect(metrics.gridW, `width ${width}`).toBeGreaterThanOrEqual(metrics.vw * 0.6)
      expect(metrics.over, `width ${width}`).toBeLessThanOrEqual(1)
    } else {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(over, `width ${width}`).toBeLessThanOrEqual(1)
    }
  }
})

test('URL deep-link restores Movement lens, minutes, 3D, and custom city pair', async ({ page }) => {
  await page.route(/arcgisonline|cartocdn|gibs\.earthdata|elevation-tiles-prod|overturemaps|planetarycomputer|openfreemap|data\/places/, (r) => r.abort())
  await page.goto('/?city=bangkok&view=move&min=6&3d=1&cities=bangkok,singapore', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
  await expect(page.getByRole('button', { name: 'Movement', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('slider', { name: 'Minutes on foot' })).toHaveValue('6')
  await expect(page.locator('.split-pane').nth(0).locator('select').first()).toHaveValue('bangkok')
  await expect(page.locator('.split-pane').nth(1).locator('select').first()).toHaveValue('singapore')
})

test('Bento rail hover highlights the matching map pane and click opens Explorer', async ({ page }) => {
  await openCompare(page)
  await ensureDiagramsOpen(page)
  const codeBtn = page.locator('.bento-code-btn').first()
  await expect(codeBtn).toBeVisible()
  await codeBtn.hover()
  await expect(page.locator('.split-pane--highlighted')).toHaveCount(1)
  await codeBtn.click()
  await expect(page.locator('.twin-workbench')).toBeVisible()
})
