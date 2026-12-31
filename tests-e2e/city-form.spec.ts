import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/** The two sources are far away and not ours: what is tested here is what the
 *  screen says when one of them answers and the other does not. */
const open = async (page: Page, green: 'all trees' | 'down') => {
  await page.route(/arcgisonline|cartocdn|gibs\.earthdata|elevation-tiles-prod/, (r) => r.abort())
  await page.route(/overturemaps|data\/places/, (r) => r.abort())
  await page.goto('/?city=barcelona&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  const picture = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 260
    const x = c.getContext('2d')!; x.fillStyle = 'rgb(0,100,0)'; x.fillRect(0, 0, 260, 260)
    return c.toDataURL().split(',')[1]
  })
  await page.route(/planetarycomputer/, (r) => (green === 'down' ? r.abort()
    : r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(picture, 'base64') })))
  await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
}
const lens = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const values = (page: Page) => page.locator('.split-pane').first().locator('.split-pane-stat-value').allTextContents()

test('a source that does not answer is a dash, never a zero, and the other one still shows', async ({ page }) => {
  await open(page, 'all trees')
  await lens(page, 'Green').click()
  await expect.poll(() => values(page)).toEqual(['100%', '100%', '—', '0.0%'])
  await lens(page, 'Figure-ground').click()
  await expect.poll(() => values(page)).toEqual(['—', '—', '—', '100%'])
  await expect(page.locator('.split-pane-heights').first()).toHaveText(/No building outlines came back/)
})

test('nothing answers: the pane says so', async ({ page }) => {
  await open(page, 'down')
  await lens(page, 'Green').click()
  await expect.poll(() => values(page)).toEqual(['—', '—', '—', '—'])
  await expect(page.locator('.split-pane-heights').first()).toHaveText(/No land cover data came back/)
})

test('one ground and one thing on it, and the city facts come back afterwards', async ({ page }) => {
  await open(page, 'all trees')
  const facts = page.locator('.split-pane').first().getByText('GDP/PC')
  const on = async () => (await page.locator('.lens-strip button[aria-pressed="true"]').all()).length
  await expect(facts).toBeVisible()
  await lens(page, 'Figure-ground').click()
  await expect(facts).toHaveCount(0)
  // What is on top stays when the ground under it changes, and the other way round.
  for (const top of ['City image', 'Space syntax', 'Movement']) {
    await lens(page, top).click()
    await expect(lens(page, top)).toHaveAttribute('aria-pressed', 'true')
    await expect(lens(page, 'Figure-ground')).toHaveAttribute('aria-pressed', 'true')
    expect(await on()).toBe(2)
  }
  await lens(page, 'Green').click()
  await expect(lens(page, 'Movement')).toHaveAttribute('aria-pressed', 'true')
  await expect(lens(page, 'Figure-ground')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => { const q = new URL(page.url()).searchParams; return [q.get('view'), q.get('over')] }).toEqual(['green', 'move'])
  await lens(page, 'Movement').click()
  await lens(page, 'Satellite').click()
  await expect(facts).toBeVisible()
})

for (const width of [320, null]) test(`the measured square is clear of the numbers and the line, and nothing runs off the side${width ? ` at ${width} px` : ''}`, async ({ page }) => {
  if (width) await page.setViewportSize({ width, height: 640 })
  await open(page, 'all trees')
  await lens(page, 'Green').click()
  await expect.poll(async () => (await values(page))[0]).toBe('100%')
  const { dock, line, pane, wide } = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    return { dock: box('.split-pane-stats'), line: box('.split-pane-heights'), pane: box('.split-pane'), wide: document.documentElement.scrollWidth - innerWidth }
  })
  const half = Math.min(pane.width - 56, pane.height - 168) / 2, middle = pane.top + pane.height / 2
  expect(dock.bottom).toBeLessThanOrEqual(middle - half)
  expect(line.top).toBeGreaterThanOrEqual(middle + half)
  expect(wide).toBeLessThanOrEqual(0)
})

test('the line under a 3D map names the source that was drawn', async ({ page }) => {
  await open(page, 'down')
  const lines = await page.evaluate(async () => {
    const { coverageLine } = await import(/* @vite-ignore */ String('/src/lib/city-3d.ts'))
    const outlines = { solids: { type: 'FeatureCollection', features: [] }, coverage: { total: 1, height: 1, floors: 0, satellite: 0, unknown: 0, osmDate: '2026-12-16' } }
    const kranj = { id: 'kranj', name: 'Kranj' }
    return [coverageLine(kranj), coverageLine(kranj, outlines), coverageLine({ id: 'nowhere', name: 'Nowhere' }, null)]
  })
  expect(lines[0]).toContain('OpenStreetMap')
  expect(lines[1]).toMatch(/1 recorded, 0 unknown.*2 × 2 km\. Overture Maps/)
  expect(lines[2]).toContain('No buildings for Nowhere')
})

/** Share of the map's middle that is tree green, read off the screen. */
const greenOnScreen = async (page: Page) => {
  const shot = (await page.locator('.split-pane').first().screenshot()).toString('base64')
  return page.evaluate(async (data) => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode()
    const c = document.createElement('canvas'); c.width = c.height = 100
    const x = c.getContext('2d')!; x.drawImage(img, img.width / 2 - 50, img.height / 2 - 50, 100, 100, 0, 0, 100, 100)
    const d = x.getImageData(0, 0, 100, 100).data
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 30 && d[i + 1] > d[i + 2] + 20) n++
    return n / 10_000
  }, shot)
}

test('green is really on the map under the security policy the site is served with', async ({ page }) => {
  const policy = /Content-Security-Policy: (.*)/.exec(readFileSync('public/_headers', 'utf8'))![1]
  // The dev server needs inline scripts; everything else is the live policy.
  const live = policy.split('; ').filter((rule) => !/^(script-src|default-src|style-src)/.test(rule)).join('; ')
  await page.route((url) => url.pathname === '/', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': live } })
  })
  const refused: string[] = []
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) refused.push(m.text()) })
  await open(page, 'all trees')
  await lens(page, 'Green').click()
  // Each try screenshots the pane; tiles fade in, so 5 s is too tight under load.
  await expect.poll(() => greenOnScreen(page), { timeout: 20_000 }).toBeGreaterThan(0.9)
  expect(refused).toEqual([])
})

test('asking again works once the source is back', async ({ page }) => {
  await open(page, 'down')
  await lens(page, 'Green').click()
  const again = page.locator('.split-pane').first().getByRole('button', { name: 'Try again' })
  await expect(again).toBeVisible()
  await page.unroute(/planetarycomputer/)
  await page.route(/planetarycomputer/, async (r) => r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 260
    const x = c.getContext('2d')!; x.fillStyle = 'rgb(0,100,0)'; x.fillRect(0, 0, 260, 260)
    return c.toDataURL().split(',')[1]
  }), 'base64') }))
  await again.click()
  await expect.poll(async () => (await values(page))[0]).toBe('100%')
})

test('buildings of another source never stand in for the ones that did not come', async ({ page }) => {
  let own = 0
  page.on('request', (r) => { if (/bkk-buildings/.test(r.url())) own++ })
  await open(page, 'all trees')
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  await lens(page, 'Figure-ground').click()
  await expect(page.locator('.split-pane-heights').first()).toHaveText(/Nothing is drawn/)
  await lens(page, '3D').click()
  await page.waitForTimeout(1500)
  expect(own).toBe(0)
})

const paneSize = async (page: Page) => page.evaluate(() => {
  const pane = document.querySelector('.split-pane')!.getBoundingClientRect()
  return { width: pane.width, height: pane.height }
})
test('eight maps on a tablet each keep room for a map', async ({ page, isMobile }) => {
  test.skip(isMobile, 'uses a wheel')
  await page.setViewportSize({ width: 1024, height: 768 })
  await open(page, 'all trees')
  await page.getByRole('button', { name: '8×' }).click()
  await lens(page, 'Green').click()
  await expect.poll(async () => (await values(page))[0]).toBe('100%')
  const { height } = await paneSize(page)
  expect(height).toBeGreaterThanOrEqual(300)
  expect(await page.locator('.split-grid').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  // The cities below can be reached: a wheel over the numbers scrolls the page.
  const dock = (await page.locator('.split-pane-stats').first().boundingBox())!
  await page.mouse.move(dock.x + dock.width / 2, dock.y + dock.height / 2)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.locator('.split-grid').evaluate((el) => el.scrollTop)).toBeGreaterThan(100)
})

test('four maps fit a small laptop without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await open(page, 'all trees')
  await page.getByRole('button', { name: '4×' }).click()
  await expect(page.locator('.split-pane')).toHaveCount(4)
  expect(await page.locator('.split-grid').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
})

test('a drawn ground offers its surroundings, and the choice is remembered', async ({ page }) => {
  await open(page, 'all trees')
  const around = page.getByLabel('Around the square')
  await expect(around).toHaveCount(0) // over the photograph there is nothing to choose
  await lens(page, 'Figure-ground').click()
  await expect(around).toHaveValue('streets')
  await around.selectOption('photo')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByLabel('Around the square')).toHaveValue('photo')
})
