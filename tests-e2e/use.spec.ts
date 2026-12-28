import { expect, test } from '@playwright/test'

test('/use writes a line that opens what was chosen, and fits the screen', async ({ page }) => {
  page.setDefaultTimeout(10_000)
  await page.goto('/use')
  const line = page.getByLabel('Your line', { exact: true })
  await expect(line).toContainText('name=Bangkok')
  await expect(page.locator('blockquote')).toContainText('© OpenStreetMap contributors')

  const kranj = await page.getByRole('option', { name: /^Kranj:/ }).getAttribute('value')
  await page.getByRole('combobox', { name: 'City' }).selectOption(kranj!)
  await page.getByRole('combobox', { name: 'Ground' }).selectOption('shade')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('th')
  await page.getByLabel('Open in 3D').check()
  const src = /src="([^"]+)"/.exec((await line.textContent())!)![1]
  expect(Object.fromEntries(new URL(src).searchParams)).toMatchObject({ name: 'Kranj', tz: 'Europe/Ljubljana', view: 'shade', over: 'move', '3d': '1', lang: 'th' })
  // The preview is the very same line, on this copy of the site.
  await expect(page.locator('iframe')).toHaveAttribute('src', src.replace(/^https:\/\/[^/]+/, ''))
  await expect(page.frameLocator('iframe').locator('.embed-credit')).toContainText('Cityhub')

  // A point of one's own: nothing to copy until it is a point, and no Sun without a clock.
  await page.getByRole('combobox', { name: 'City' }).selectOption('own')
  await page.getByLabel('Latitude, longitude').fill('somewhere')
  await expect(page.getByText('That is not a point yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy the line' })).toBeDisabled()
  await page.getByLabel('Latitude, longitude').fill('(41.3839 2.1764)')
  await page.getByRole('textbox', { name: 'Name' }).fill('Barcelona')
  await expect(line).toContainText('name=Barcelona')
  await expect(line).not.toContainText('shade')
  // Thai cities are found by their own names, not only by a landmark.
  await expect(page.getByRole('option', { name: 'Nakhon Ratchasima (Korat): Thao Suranari Monument' })).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
