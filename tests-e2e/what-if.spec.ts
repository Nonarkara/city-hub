import { expect, test, type Page } from '@playwright/test'

/** Real streets: the figures themselves are proved in tests/city-walk.spec.ts. */
const KRANJ = '/embed?at=46.23896,14.355521&name=Kranj&view=figure'
const esri = (page: Page) => { const asked: string[] = []; page.on('request', (r) => { if (r.url().includes('arcgisonline')) asked.push(r.url()) }); return asked }
const note = (page: Page) => page.locator('.embed-what p')
const CHANGE = /(\d+)% → (\d+)%/

test('a drawn ground asks Esri for nothing; Satellite does, unless the page rules it out', async ({ page }) => {
  const asked = esri(page)
  await page.goto(KRANJ)
  await expect(page.locator('.split-pane-stat').first()).toHaveText(/\d%/, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Satellite', exact: true }).click()
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  await page.goto('about:blank') // else the old page's last tiles are counted
  asked.length = 0
  await page.goto('/embed?at=46.23896,14.355521&name=Kranj&sat=0')
  await expect(page.getByRole('button', { name: 'Figure-ground' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Satellite', exact: true })).toHaveCount(0)
  await expect(page.locator('.embed-credit')).not.toContainText('Esri')
  await page.waitForTimeout(1500)
  expect(asked).toEqual([])
})

test('a shared idea opens measured, can be undone, and two presses draw another', async ({ page }) => {
  await page.goto(`${KRANJ}&over=move&link=46.23638,14.35408,46.23547,14.35328`)
  await expect(note(page)).toHaveText(CHANGE, { timeout: 40_000 })
  const [, before, after] = (await note(page).textContent())!.match(CHANGE)!.map(Number)
  expect(after).toBeGreaterThan(before)
  await expect(note(page)).toContainText('An idea, not a plan')
  await expect(page.locator('.split-pane-stat').first()).toContainText(`${after}%`)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const dock = page.locator('.split-pane-stats')
  await expect(dock).toContainText('with the drawn path')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(dock).not.toContainText('with the drawn path')
  await expect(note(page)).toHaveText(/Press two points/)
  await expect(page.locator('.split-pane-stat').first()).toContainText(`${before}%`)
  const box = (await page.locator('.split-pane-map').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.5)
  await expect(note(page)).toHaveText(/where it should end/)
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.55)
  await expect(note(page)).toHaveText(/% → |No street within 60 m/, { timeout: 40_000 })
})

test('a bad path does not take a good one with it, and a lost connection loses no idea', async ({ page }) => {
  const good = '46.23638,14.35408,46.23547,14.35328'
  await page.goto(`${KRANJ}&over=move&link=10,10,10.001,10;${good}`)
  await expect(note(page)).toHaveText(/No street within 60 m.*% → /, { timeout: 40_000 })
  // From the keyboard: Enter puts a point under the cross. The figures stay marked as imagined.
  const canvas = page.locator('canvas.maplibregl-canvas')
  await canvas.focus()
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText(/where it should end/)
  await page.keyboard.press('Enter') // the same spot again is a double press, not a path
  await expect(note(page)).toHaveText(/where it should end/)
  await expect(page.locator('.split-pane-stats')).toContainText('with the drawn path')

  let down = true
  await page.route(/overturemaps/, (r) => (down ? r.abort() : r.continue()))
  await page.goto('about:blank')
  await page.goto(`${KRANJ}&over=move&sat=0&link=${good}`)
  await expect(note(page)).toHaveText(/could not be measured/, { timeout: 40_000 })
  // Another complaint does not hide the failure, nor pretend that something is being measured.
  const box = (await page.locator('.split-pane-map').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.02, box.y + box.height * 0.3)
  await page.mouse.click(box.x + box.width * 0.98, box.y + box.height * 0.75)
  await expect(note(page)).toHaveText(/under 1 km.*could not be measured/)
  down = false
  await page.locator('.embed-what').getByRole('button', { name: 'Try again' }).click()
  await expect(note(page)).toHaveText(CHANGE, { timeout: 40_000 })
  await expect(note(page)).not.toContainText('could not be measured')
  // Leaving Walking and coming back measures afresh, and says so.
  down = true
  await page.goto('about:blank')
  await page.goto(`${KRANJ}&over=move&sat=0&link=${good}`)
  await expect(note(page)).toHaveText(/could not be measured/, { timeout: 40_000 })
  down = false
  await page.getByRole('button', { name: 'Space syntax' }).click()
  await page.getByRole('button', { name: 'Walking' }).click()
  await expect(note(page)).toHaveText(/^\d+% → \d+%.*An idea, not a plan/, { timeout: 40_000 })
})

test('four cities stand side by side under one row of buttons, each square at one scale', async ({ page }) => {
  const imagery: string[] = []
  page.on('request', (r) => { if (/arcgis|esri/i.test(new URL(r.url()).hostname)) imagery.push(r.url()) })
  await page.goto('/embed?at=18.78695,98.98657&name=Chiang%20Mai&at=3.157968,101.711205&name=Kuala%20Lumpur&at=10.776587,106.700918&name=Ho%20Chi%20Minh%20City&at=23.718843,90.388153&name=Dhaka&sat=0')
  const panes = page.locator('.split-pane')
  await expect(panes).toHaveCount(4)
  for (let i = 0; i < 4; i++) await expect(panes.nth(i).locator('.split-pane-stat').first()).toHaveText(/\d%/, { timeout: 30_000 })
  // Equal figures above equal maps is what makes the squares one scale.
  const figures = await panes.evaluateAll((all) => all.map((p) => p.querySelector<HTMLElement>('.split-pane-stats')!.offsetHeight))
  expect(new Set(figures).size).toBe(1)
  await expect(page.locator('.embed-bar')).toHaveCount(1)
  await page.getByRole('button', { name: 'Green', exact: true }).click()
  for (let i = 0; i < 4; i++) await expect(panes.nth(i).locator('.split-pane-stats')).toContainText(/trees/i, { timeout: 30_000 })
  // What a model is gets said once, under them all.
  await page.getByRole('button', { name: 'Space syntax' }).click()
  await expect(page.locator('.embed-credit')).toContainText('A model, not a count')
  // A commercial page asks for no satellite, so none is fetched.
  expect(imagery).toEqual([])
})
