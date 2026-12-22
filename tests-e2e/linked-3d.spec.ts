import { expect, test, type Page } from '@playwright/test'

/**
 * The linked camera and the shared 3D scene, as rendered.
 *
 * Tiles are stubbed: these tests are about what the map draws from our own
 * files and where the cameras point, not about whether Esri is quick today.
 * The scale bar is read as the witness for scale because it is what the reader
 * sees; two bars with the same label and length mean the same ground.
 */
const PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64')

const open = async (page: Page, { path = '/?city=kranj&lens=esri-imagery', tileDelay = 0 } = {}) => {
  await page.route(/arcgisonline|elevation-tiles-prod|cartocdn|gibs\.earthdata/, async (route) => {
    if (tileDelay) await new Promise((r) => setTimeout(r, tileDelay))
    await route.fulfill({ contentType: 'image/png', body: PX }).catch(() => {})
  })
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.split-pane').first()).toBeVisible()
}

const bars = (page: Page) => page.locator('.maplibregl-ctrl-scale').evaluateAll((els) =>
  els.map((el) => ({ label: el.textContent, width: Math.round(parseFloat((el as HTMLElement).style.width)) })))

const expectSameScale = async (page: Page) => {
  await expect.poll(async () => {
    const [a, b] = await bars(page)
    return !!a?.label && a.label === b?.label && Math.abs(a.width - b.width) <= 1
  }).toBe(true)
}

/** Zoom the first pane out the way this device's reader would. */
const zoomOut = async (page: Page) => {
  const box = (await page.locator('.split-pane-map').first().boundingBox())!
  if (test.info().project.name.includes('mobile')) {
    await page.locator('.split-pane-map canvas').first().focus()
    await page.keyboard.press('-')
    return
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 900)
}

test('two cities open at one ground scale and stay there when one is moved', async ({ page }) => {
  await open(page)
  await expectSameScale(page)
  const before = await bars(page)

  await zoomOut(page)
  await expect.poll(async () => JSON.stringify(await bars(page))).not.toBe(JSON.stringify(before))
  await expectSameScale(page)
})

test('unlinked, a pane moves alone; relinking brings the other back', async ({ page }) => {
  await open(page)
  await expectSameScale(page)
  const link = page.getByRole('button', { name: 'Same scale' })
  await link.click()
  await expect(link).toHaveAttribute('aria-pressed', 'false')
  const [, second] = await bars(page)
  await zoomOut(page)
  await expect.poll(async () => JSON.stringify((await bars(page))[0])).not.toBe(JSON.stringify(second))
  expect((await bars(page))[1]).toEqual(second)
  await link.click()
  await expectSameScale(page)
})

test('3D says how much it knows, and a click names the source', async ({ page }, testInfo) => {
  await open(page)
  await page.getByRole('button', { name: '3D', exact: true }).click()
  const note = page.locator('.split-pane-heights').first()
  await expect(note).toHaveText(/^[\d,]+ of [\d,]+ buildings have a sourced height\. The rest lie flat\.$/)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: testInfo.outputPath('3d.png') })

  const box = (await page.locator('.split-pane-map').first().boundingBox())!
  const popup = page.locator('.popup-building')
  for (let i = 0; i < 30 && !(await popup.count()); i++) {
    await page.mouse.click(box.x + box.width * (0.3 + 0.08 * (i % 6)), box.y + box.height * (0.45 + 0.07 * Math.floor(i / 6)))
  }
  await expect(popup).toContainText(/OpenStreetMap|Google Open Buildings/)
  await expect(popup.locator('strong')).toHaveText(/m$|^Height unknown$/)
})

test('changing city while tiles are still loading keeps 3D and brings its own buildings', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => { if (r.url().includes('/geo/')) asked.push(new URL(r.url()).pathname) })
  await open(page, { tileDelay: 1500 })
  await page.getByRole('button', { name: '3D', exact: true }).click()
  await expect.poll(() => asked).toContain('/geo/kranj-buildings.geojson')
  await page.locator('.split-pane').first().getByLabel('City', { exact: true }).selectOption('ljubljana')
  await expect.poll(() => asked).toContain('/geo/ljubljana-buildings.geojson')
  await expectSameScale(page)
})
