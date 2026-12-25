import { expect, test } from '@playwright/test'

// Audit 24 Dec 2026: on the Bangkok cockpit, panels sat on top of controls —
// LIVE INSIGHTS over COPY THE BRIEF, the rail over FEEDS, the city card over the
// timeline, the situation brief over its own buttons, the panels over the map
// credits. A control whose centre is under another element cannot be used.
for (const [width, height] of [[390, 844], [1024, 768], [1280, 800], [1440, 900]]) {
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

    // Audit 25 Dec 2026: panels on top of panels — the ASEAN strip under the
    // intel bar and the alerts, the 50-districts band under both side panels,
    // the twin's stats running out of the right panel.
    const geometry = await page.evaluate(() => {
      const SEL = '.asean-strip, .intel-dock .intel-bar, .freshness-panel, .sit-brief, .small-multiples-wrap, .disaster-panel, .maplibregl-ctrl-attrib, .city-facts-card, .time-scrubber, .counterpart-strip, .alert-peek, .bottom-strip'
      const els = [...document.querySelectorAll<HTMLElement>(SEL)].filter((e) => {
        const b = e.getBoundingClientRect()
        return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'
      })
      const out: string[] = []
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        const a = els[i].getBoundingClientRect(), c = els[j].getBoundingClientRect()
        const x = Math.min(a.right, c.right) - Math.max(a.left, c.left)
        const y = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top)
        if (x > 1 && y > 1) out.push(`${els[i].className.split(' ')[0]} on ${els[j].className.split(' ')[0]}`)
      }
      const ki = document.querySelector('.ki-stats--6')
      if (ki && ki.scrollWidth > ki.clientWidth + 1) out.push(`ki-stats ${ki.scrollWidth} > ${ki.clientWidth}`)
      const read = document.querySelector('.hud-reading')
      if (read && read.getBoundingClientRect().width < 100) out.push('hud-reading squeezed')
      return out
    })
    expect(geometry).toEqual([])
  })
}
