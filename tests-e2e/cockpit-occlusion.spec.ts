import { expect, test } from '@playwright/test'

// Audit 24 Dec 2026: on the Bangkok cockpit, panels sat on top of controls —
// LIVE INSIGHTS over COPY THE BRIEF, the rail over FEEDS, the city card over the
// timeline, the situation brief over its own buttons, the panels over the map
// credits. A control whose centre is under another element cannot be used.
for (const [width, height] of [[390, 844], [1024, 768], [1440, 900]]) {
  test(`nothing covers a control on the cockpit at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/?city=bangkok&lens=esri-imagery', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('.maplibregl-ctrl-scale').first()).toBeAttached()
    const exit = page.getByRole('button', { name: /EXIT/ })
    if (await exit.count()) await exit.click()
    await expect(page.locator('.split-compare')).toHaveCount(0)
    await expect(page.locator('.sit-brief')).toBeVisible()
    await page.waitForTimeout(1500) // panels slide in

    const covered = await page.evaluate(() => {
      const out: string[] = []
      for (const e of document.querySelectorAll<HTMLElement>('button, a[href], input, summary, select')) {
        const s = getComputedStyle(e), b = e.getBoundingClientRect()
        if (!b.width || !b.height || s.visibility === 'hidden') continue
        const x = b.left + b.width / 2, y = b.top + b.height / 2
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue
        // Scrolled out of its own list is not covered.
        let clipped = false
        for (let n = e.parentElement; n; n = n.parentElement) {
          const o = getComputedStyle(n)
          if (/(auto|scroll|hidden)/.test(o.overflowX + o.overflowY)) {
            const r = n.getBoundingClientRect()
            if (y < r.top || y > r.bottom || x < r.left || x > r.right) { clipped = true; break }
          }
        }
        if (clipped) continue
        const top = document.elementFromPoint(x, y)
        if (top && top !== e && !e.contains(top) && !top.contains(e)) {
          out.push(`${e.className || e.tagName} "${(e.textContent ?? '').trim().slice(0, 20)}" under ${top.className || top.tagName}`)
        }
      }
      return out
    })
    expect(covered).toEqual([])
  })
}
