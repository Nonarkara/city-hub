import { crc32, deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

/**
 * The linked camera and the shared 3D scene, as rendered.
 *
 * Tiles are stubbed: these tests are about what the map draws from our own
 * files and where the cameras point, not about whether Esri is quick today.
 * The scale bar is read as the witness for scale because it is what the reader
 * sees; two bars with the same label and length mean the same ground.
 */
/** A 256px PNG tile painted by `rgb`. */
const tile = (rgb: (x: number, y: number) => number[]) => {
  const rows = Buffer.concat(Array.from({ length: 256 }, (_, y) =>
    Buffer.from([0, ...Array.from({ length: 256 }, (_, x) => rgb(x, y)).flat()])))
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const size = Buffer.alloc(4), crc = Buffer.alloc(4)
    size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, crc])
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 2, 0, 0, 0])), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
/** Terrarium encoding: metres = red * 256 + green - 32768. An arbitrary colour
 *  is ground kilometres high or deep, and the camera moves off to match it. */
const ground = (m: number) => [128 + Math.floor(m / 256), Math.floor(m) % 256, 0]
const PX = tile(() => [58, 74, 60])
const SEA_LEVEL = tile(() => ground(0))
const HILLS = tile((x, y) => ground(500 + 350 * Math.sin((x / 128) * Math.PI) * Math.cos((y / 128) * Math.PI)))

const open = async (page: Page, { path = '/?city=kranj&lens=esri-imagery', tileDelay = 0, dem = SEA_LEVEL } = {}) => {
  await page.route(/arcgisonline|elevation-tiles-prod|cartocdn|gibs\.earthdata/, async (route) => {
    if (tileDelay) await new Promise((r) => setTimeout(r, tileDelay))
    await route.fulfill({ contentType: 'image/png', body: route.request().url().includes('elevation-tiles') ? dem : PX }).catch(() => {})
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
  const note = page.locator('.split-pane-heights').first().locator('span')
  await expect(note).toHaveText(/^Building heights: [\d,]+ recorded, .*[\d,]+ unknown and drawn flat\. OpenStreetMap, \d+ \w+ \d{4}\.$/)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: testInfo.outputPath('3d.png') })

  const box = (await page.locator('.split-pane-map').first().boundingBox())!
  const popup = page.locator('.popup-building')
  for (let i = 0; i < 30 && !(await popup.count()); i++) {
    await page.mouse.click(box.x + box.width * (0.3 + 0.08 * (i % 6)), box.y + box.height * (0.45 + 0.07 * Math.floor(i / 6)))
    await page.waitForTimeout(400) // slower than a double-click, which zooms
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
    await page.waitForTimeout(400)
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

test('changing city from fully zoomed out keeps one scale', async ({ page }) => {
  test.skip(test.info().project.name.includes('mobile'), 'needs a wheel')
  await open(page)
  const box = (await page.locator('.split-pane-map').first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 1200); await page.waitForTimeout(120) }
  await expectSameScale(page)
  // Singapore's own limit is tighter than Kranj's: applying it used to clamp the
  // map, and the clamp was taken for the reader moving it.
  await page.locator('.split-pane').first().getByLabel('City', { exact: true }).selectOption('singapore')
  await expect(page.locator('.split-pane').first().getByLabel('City', { exact: true })).toHaveValue('singapore')
  await page.waitForTimeout(400)
  await expectSameScale(page)
})

test('City image adds one row on a phone, not two', async ({ page }) => {
  test.skip(!test.info().project.name.includes('mobile'), 'phone layout')
  await open(page)
  await page.getByRole('button', { name: 'City image', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Districts', exact: true })).toBeVisible()
  expect(await page.locator('.city-image-nav').evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(84)
  // The caption card must not sit on the scale bar.
  const [card, bar] = await page.evaluate(() => ['.city-image-caption', '.maplibregl-ctrl-scale'].map((q) => {
    const r = document.querySelector(q)!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }
  }))
  expect(card.bottom).toBeLessThanOrEqual(bar.top)
})

test('leaving 3D while a map is still gliding over hills keeps one scale', async ({ page }) => {
  test.slow() // passes alone in half the limit; late in a long run a software-drawn 3D map is slower
  test.skip(test.info().project.name.includes('mobile'), 'needs a mouse flick')
  await open(page, { dem: HILLS })
  const button = page.getByRole('button', { name: '3D', exact: true })
  const box = (await page.locator('.split-pane-map').first().boundingBox())!
  // Several flicks: where the glide is cut decides how far the ground differs.
  for (const [dx, dy] of [[240, -150], [-200, 160], [240, -150]]) {
    await button.click()
    await page.waitForTimeout(3000)
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let k = 1; k <= 6; k++) { await page.mouse.move(x + (dx * k) / 6, y + (dy * k) / 6); await page.waitForTimeout(12) }
    await page.mouse.up()
    await page.waitForTimeout(250)
    await button.click()
    await page.waitForTimeout(1300)
    await expectSameScale(page)
  }
})

test('on a slow phone the header is already the phone header while the maps load', async ({ page }) => {
  test.skip(!test.info().project.name.includes('mobile'), 'phone layout')
  // Hold the comparison's own code back, as a slow connection does.
  let release = () => {}
  const held = new Promise<void>((r) => { release = r })
  await page.route(/SplitCompare/, async (route) => { await held; await route.continue().catch(() => {}) })
  // And Google Fonts never answers. The page has to stand without it.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, () => {})
  await page.goto('/?city=kranj&lens=esri-imagery', { waitUntil: 'commit' })
  await expect(page.locator('.split-loading')).toBeVisible()
  const more = (await page.locator('[aria-label="More"]').first().boundingBox())!
  expect(more.height).toBeGreaterThanOrEqual(44)
  expect(more.width).toBeLessThanOrEqual(60)
  await expect(page.locator('.topbar-research-btn')).toBeHidden()
  release()
})

test('the Bangkok layer list really turns the 3D buildings off and on', async ({ page }) => {
  test.slow() // passes alone in half the limit; late in a long run a software-drawn 3D map is slower
  test.skip(test.info().project.name.includes('mobile'), 'the layer list is a sheet over the map on phones')
  await open(page, { path: '/?city=bangkok&lens=esri-imagery' })
  await page.getByRole('button', { name: 'Close compare' }).click()
  const map = page.locator('.map-container')
  await expect(map).toBeVisible()
  // The layer list belongs to the analyst view, reached from the command palette.
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('SWITCH TO ANALYST')
  await page.getByText('SWITCH TO ANALYST').first().click()
  const toggle = page.locator('.layer-item', { hasText: '3D BUILDINGS' })
  await expect(toggle).toHaveClass(/layer-item--active/)
  await page.waitForTimeout(4000)
  const box = (await map.boundingBox())!
  // Clicks that land on the map itself, not on a panel over it.
  const found = async () => {
    for (let i = 0; i < 24; i++) {
      const x = box.x + box.width * (0.3 + 0.05 * (i % 8)), y = box.y + box.height * (0.45 + 0.1 * Math.floor(i / 8))
      if (!(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName === 'CANVAS', [x, y]))) continue
      await page.mouse.click(x, y)
      await page.waitForTimeout(350)
      if (await page.locator('.popup-building').count()) { await page.locator('.popup-building ~ .maplibregl-popup-close-button').click(); return true }
    }
    return false
  }
  expect(await found()).toBe(true)
  await toggle.click()
  await page.waitForTimeout(800)
  expect(await found()).toBe(false)
  await toggle.click()
  await page.waitForTimeout(800)
  expect(await found()).toBe(true)
})

test('the web fonts are used once Google does answer', async ({ page }) => {
  await page.route(/fonts\.googleapis\.com/, (route) => route.fulfill({ contentType: 'text/css', body: '/* */' }))
  await page.goto('/?city=kranj', { waitUntil: 'commit' })
  await expect(page.locator('#webfonts')).toHaveJSProperty('media', 'all')
})
