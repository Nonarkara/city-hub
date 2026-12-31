import { expect, test } from '@playwright/test'

test('CAD export and contours stay off first load, then work from prepared files', async ({ page }) => {
  const terrainHits: string[] = []
  page.on('request', (r) => { if (r.url().includes('elevation-tiles-prod') || r.url().includes('/terrain')) terrainHits.push(r.url()) })
  await page.goto('/?city=bangkok&view=figure', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.split-compare')).toBeVisible()
  await expect(page.locator('.maplibregl-map').first()).toBeVisible()
  expect(terrainHits.filter((u) => u.includes('terrain.json') || u.includes('elevation-tiles-prod'))).toEqual([])

  await page.getByRole('button', { name: 'Contours' }).click()
  await expect(page.locator('.split-pane-heights').first()).toContainText(/m ·|Terrain data missing|No contour/, { timeout: 20_000 })

  const exportBtn = page.getByRole('button', { name: /Export/ })
  if (await exportBtn.count()) await exportBtn.first().click()
  await page.getByRole('button', { name: 'CAD (DXF)' }).click()
  await expect(page.locator('.cad-panel')).toBeVisible()
  await expect(page.locator('.cad-panel')).toContainText('Bangkok')
  await page.keyboard.press('Escape')
  await expect(page.locator('.cad-panel')).toHaveCount(0)
})

test('narrow screens keep Method and reach CAD through Export', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?city=bangkok&view=figure', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Method' })).toBeVisible()
  await page.getByRole('button', { name: /Export/ }).click()
  await expect(page.getByRole('button', { name: 'CAD (DXF)' })).toBeVisible()
})
