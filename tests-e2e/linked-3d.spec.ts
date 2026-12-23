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
    const all = await bars(page)
    return all.length > 1 && !!all[0].label && all.every((b) => b.label === all[0].label && Math.abs(b.width - all[0].width) <= 1)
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
  await expect(popup.locator('strong')).toHaveText(/m$|^80 m or more$|^Height unknown$/)

  // And the next click answers too. The open popup used to swallow every
  // second one.
  let answered = 0
  for (let i = 0; i < 12; i++) {
    const at = { x: box.x + box.width * (0.3 + 0.08 * (i % 6)), y: box.y + box.height * (0.5 + 0.1 * Math.floor(i / 6)) }
    // On a phone the open popup covers much of the map; a tap on it is not a
    // tap on a building.
    if (await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.maplibregl-popup'), at)) continue
    await popup.evaluateAll((els) => els.forEach((el) => el.setAttribute('data-old', '')))
    await page.mouse.click(at.x, at.y)
    const now = await page.locator('.popup-building').evaluateAll((els) => els.map((el) => el.hasAttribute('data-old')))
    if (now.length) { expect(now).toEqual([false]); answered++ }
  }
  expect(answered).toBeGreaterThan(1)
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

test('closing the first of four maps leaves the rest where they were, at one scale', async ({ page }) => {
  test.skip(test.info().project.name.includes('mobile'), 'same code path; four stacked maps only slow the phone run')
  await open(page)
  await page.getByRole('button', { name: '4×' }).click()
  await expect(page.locator('.split-pane')).toHaveCount(4)
  await expectSameScale(page)
  const before = await bars(page)
  const names = await page.locator('.split-pane-city').allTextContents()
  await page.getByRole('button', { name: 'Remove pane 1' }).click({ force: true })
  await expect(page.locator('.split-pane')).toHaveCount(3)
  expect(await page.locator('.split-pane-city').allTextContents()).toEqual(names.slice(1))
  await expectSameScale(page)
  expect((await bars(page))[0]).toEqual(before[1])
})

test('a coarse NASA lens pulls every map back together, and returns', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'SYNC LENS' }).click() // off: only one lens changes
  await expectSameScale(page)
  const street = await bars(page)
  const lens = page.getByRole('combobox', { name: 'Satellite lens' }).first()
  await lens.selectOption('nasa-ndvi')
  await expect.poll(async () => (await bars(page))[0].label).toMatch(/km$/)
  await expectSameScale(page)
  await lens.selectOption('esri-imagery')
  await expect.poll(async () => bars(page)).toEqual(street)
})
