import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('searched city with no published area keeps readings, evidence and both maps usable', async ({ page }, testInfo) => {
  if (testInfo.project.use.isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/geocoding-api.open-meteo.com/**', (route) => route.fulfill({
    json: { results: [{
      id: 1, name: 'Khatgal', latitude: 50.44, longitude: 100.16,
      country: 'Mongolia', country_code: 'mn', timezone: 'Asia/Ulaanbaatar',
      population: 4000, feature_code: 'PPL',
    }] },
  }))
  await page.route('https://api.open-meteo.com/v1/forecast?*', (route) => {
    // Several places are asked for at once and answered as a list, in order.
    const each = new URL(route.request().url()).searchParams.get('latitude')!.split(',').map((lat) => (lat === '50.44' ? 7 : 19)).map((temp) => ({ current: {
      temperature_2m: temp, apparent_temperature: temp, wind_speed_10m: 12, wind_direction_10m: 90, weather_code: 0,
    } }))
    return route.fulfill({ json: each.length === 1 ? each[0] : each })
  })
  await page.route('**/air-quality-api.open-meteo.com/**', (route) => route.fulfill({ status: 503 }))
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  if (testInfo.project.use.isMobile) {
    await page.getByRole('button', { name: 'Close compare', exact: true }).click()
    await page.getByRole('button', { name: 'Open city selector' }).click()
  } else {
    await page.locator('.topbar-city-select-btn').first().click()
  }
  await page.getByRole('button', { name: 'SEARCH ANY CITY' }).first().click()
  await page.getByRole('textbox').fill('Khatgal')
  await expect(page.locator('.onboarding-result').first()).toContainText('Khatgal')
  await page.getByRole('button', { name: 'View city' }).click()

  const panes = page.locator('.split-pane')
  await expect(panes.nth(0).locator('select').first()).toHaveValue('khatgal-mn')
  await expect(panes.nth(1).locator('select').first()).toHaveValue('kranj')
  const firstCanvas = await panes.nth(0).locator('.maplibregl-canvas').elementHandle()
  const url = page.url()
  await page.getByRole('button', { name: 'Explore Khatgal', exact: true }).click()
  const explorer = page.getByRole('complementary', { name: 'Khatgal city twin' })
  await expect(explorer.getByRole('tabpanel')).toContainText('7°C')
  await explorer.getByRole('tab', { name: 'What if?' }).click()
  await expect(explorer.getByRole('tabpanel')).toContainText('No published city area')
  await expect(explorer.getByRole('slider')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('searched-city-scenario.png') })
  await explorer.getByRole('tab', { name: 'Evidence' }).click()
  await expect(explorer.getByRole('tabpanel')).toContainText('area: Not published')
  await expect(explorer.getByRole('link', { name: /Weather:/ })).toBeVisible()
  const download = page.waitForEvent('download')
  await explorer.getByRole('button', { name: 'Download evidence', exact: true }).click()
  const file = JSON.parse(await readFile((await (await download).path())!, 'utf8'))
  expect(file).toMatchObject({
    city: { id: 'khatgal-mn', boundaryAreaKm2: null, population: 4000, populationSource: 'open-meteo' },
    scenario: { status: 'unavailable', reason: 'missing-area' },
  })
  await explorer.getByRole('button', { name: 'Close city explorer' }).click()
  await expect(explorer).toHaveCount(0)
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(2)
  expect(await firstCanvas?.evaluate((canvas) => canvas.isConnected)).toBe(true)
  await expect(page).toHaveURL(url)
  await expect(panes.nth(0).locator('select').first()).toHaveValue('khatgal-mn')
  await expect(panes.nth(1).locator('select').first()).toHaveValue('kranj')
  const kranj = page.getByRole('complementary', { name: 'Kranj city twin' })
  await page.getByRole('button', { name: 'Explore Kranj', exact: true }).click()
  await expect(kranj.getByRole('tabpanel')).toContainText('19°C')
  await kranj.getByRole('tab', { name: 'What if?' }).click()
  await kranj.getByRole('slider', { name: 'Additional green area' }).fill('20')
  await kranj.getByRole('button', { name: 'Reset scenario' }).click()
  await expect(kranj.getByRole('slider', { name: 'Additional green area' })).toHaveValue('10')
  await expect(kranj.getByRole('tabpanel')).toContainText('boundaries not verified')
  await kranj.getByRole('button', { name: 'Close city explorer' }).click()
  await page.getByRole('button', { name: 'Explore Khatgal', exact: true }).click()
  await explorer.getByRole('button', { name: 'City systems & planning assumptions' }).click()
  const plan = page.getByRole('region', { name: 'Khatgal planning model' })
  await expect(plan.getByText('Khatgal: not enough local data to rank planning needs.')).toBeVisible()
  await expect(plan.getByText('No comparable ratios')).toBeVisible()
  await expect(plan.getByRole('img')).toHaveCount(0)
  await expect(plan.locator('.cm-step')).toHaveCount(0)
})

test('the rendered Plan shows assumptions without an invented water or waste balance', async ({ page }, testInfo) => {
  if (testInfo.project.use.isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/overpass', (route) => route.fulfill({ json: { elements: [] } }))
  await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  await page.getByRole('menuitem', { name: 'Plan', exact: true }).click()
  const plan = page.getByRole('region', { name: 'Bangkok planning model' })
  const water = plan.locator('.cm-sys').filter({ has: page.getByText('Water', { exact: true }) })
  const waste = plan.locator('.cm-sys').filter({ has: page.getByText('Waste', { exact: true }) })
  for (const row of [water, waste]) {
    await expect(row.locator('.cm-fig').first()).toContainText('Not available')
    await expect(row.getByRole('img')).toHaveCount(0)
    await expect(row).toContainText('ASSUMED')
  }
  await expect(water.locator('.cm-fig').nth(1)).toContainText('981,900,000 L/day')
  await expect(waste.locator('.cm-fig').nth(1)).toContainText('2,190,183 t/year generated')
  await expect(waste).toContainText('Estimated collection:')
  await expect(plan.locator('.cm-tallies')).toContainText('5 of 7 non-transit systems')
  await expect(plan.locator('.cm-step-sys').filter({ hasText: /^(Water|Waste)$/ })).toHaveCount(0)
  await water.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('plan-water-capacity.png') })
})
